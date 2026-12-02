/**
 * SQL 面板。
 *
 * 形态照搬 Foursquare Studio 的 workbook：写完查询，结果直接内联在下面；
 * 有几何列的话可以一键变成图层，不用走「导出 → 导入」那一圈。
 *
 * 补全用原生 textarea + 一个浮层列表，不引 CodeMirror —— 这个面板只需要
 * 「表名和字段名不用手打」，不需要语法高亮和折叠。为一个 300px 宽的面板引
 * 一两百 KB 的编辑器不划算。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { PanelApi } from "../shared/types";

interface TableColumn {
  name: string;
  type: string;
  geometry: boolean;
}

interface SchemaTable {
  name: string;
  columns: TableColumn[];
}

/**
 * 编辑器的灰色提示。
 *
 * 原来写死 `SELECT * FROM cities LIMIT 100` —— 但 `cities` 在库里不一定存在
 * （demo 数据是 `demo_places` / `demo_roads`…）。人照着提示抄一遍点运行，
 * 拿到的是一句 "Table with name cities does not exist"，而提示本该帮上忙
 * 而不是挖坑。
 *
 * 有真实表就用第一张，没有就退回一个不指名的写法。
 */
export function sqlPlaceholder(schema: SchemaTable[]): string {
  const table = schema[0]?.name;
  return table ? `SELECT * FROM ${table} LIMIT 100` : "SELECT * FROM <表名> LIMIT 100";
}

/**
 * 把跨进程的报错搓成一句人话。
 *
 * 原始 message 长这样：
 *
 *   Error invoking remote method 'workbench:pluginRpc:invoke':
 *   Error: Error: Catalog Error: Table with name nonexistent_table does not exist
 *
 * Electron 的 RPC 包装、我们自己的 rethrow、DuckDB 的异常类名，三层前缀
 * 都在同一行里，真正有用的那半句被挤到屏幕外面 —— 而 SQL 编辑器只有 317px 宽，
 * 报错一开始就折行，最关键的表名反而看不见。
 *
 * 只留 DuckDB 自己的描述。
 */
function cleanDbError(message: string): string {
  return (
    String(message ?? "")
      // Electron RPC 包装
      .replace(/Error invoking remote method '[^']*':\s*/g, "")
      // 我们的 rethrow 和 DuckDB 的异常类名（可能叠好几层）
      .replace(/^(Error:\s*)+/g, "")
      .replace(/^(Catalog|Parser|Binder|Conversion|Invalid Input|IO|Out of Range) Error:\s*/g, "")
      .trim() || "查询失败"
  );
}

export function SqlPanel({
  api,
  onLayer,
}: {
  api: PanelApi;
  onLayer: (table: string) => void;
}) {
  const [sql, setSql] = useState("");
  const [schema, setSchema] = useState<SchemaTable[]>([]);
  const [rows, setRows] = useState<Record<string, unknown>[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [asTable, setAsTable] = useState(false);
  const [tableName, setTableName] = useState("result");
  const [becameLayer, setBecameLayer] = useState(false);
  const [suggest, setSuggest] = useState<{ items: string[]; at: number } | null>(null);
  const area = useRef<HTMLTextAreaElement | null>(null);

  const loadSchema = useCallback(async () => {
    try {
      const result = (await api.rpc.invoke("sql.schema")) as { tables: SchemaTable[] };
      setSchema(result.tables ?? []);
    } catch {
      setSchema([]);
    }
  }, [api]);

  useEffect(() => {
    void loadSchema();
  }, [loadSchema]);

  const run = async () => {
    if (!sql.trim()) return;
    setBusy(true);
    setError(null);
    setBecameLayer(false);
    try {
      const result = (await api.rpc.invoke("sql.run", {
        sql,
        asTable,
        tableName,
        label: tableName,
      })) as { rows: Record<string, unknown>[]; becameLayer?: boolean; truncated?: boolean };
      setRows(result.rows ?? []);
      setBecameLayer(Boolean(result.becameLayer));
      if (result.becameLayer) {
        await loadSchema();
        onLayer(tableName);
      }
    } catch (err) {
      setError(cleanDbError((err as Error).message));
      setRows(null);
    } finally {
      setBusy(false);
    }
  };

  /** 光标前的那个词是什么 —— 用它决定补全表名还是字段名。 */
  const wordAt = useCallback((text: string, caret: number) => {
    const before = text.slice(0, caret);
    const match = /([A-Za-z_][A-Za-z0-9_]*)$/.exec(before);
    return match ? { word: match[1], start: caret - match[1].length } : null;
  }, []);

  const onChange = (value: string, caret: number) => {
    setSql(value);
    const found = wordAt(value, caret);
    if (!found || found.word.length < 1) {
      setSuggest(null);
      return;
    }
    const needle = found.word.toLowerCase();
    const names = new Set<string>();
    for (const table of schema) {
      if (table.name.toLowerCase().startsWith(needle)) names.add(table.name);
      for (const column of table.columns) {
        if (column.name.toLowerCase().startsWith(needle)) names.add(column.name);
      }
    }
    // 常用关键字也进补全，省得记
    for (const keyword of ["SELECT", "FROM", "WHERE", "GROUP BY", "ORDER BY", "JOIN", "ON", "ST_"]) {
      if (keyword.toLowerCase().startsWith(needle)) names.add(keyword);
    }
    setSuggest(names.size ? { items: [...names].slice(0, 8), at: found.start } : null);
  };

  const accept = (item: string) => {
    if (!suggest) return;
    const next = `${sql.slice(0, suggest.at)}${item} ${sql.slice(area.current?.selectionStart ?? sql.length)}`;
    setSql(next);
    setSuggest(null);
    area.current?.focus();
  };

  const columns = useMemo(() => Object.keys(rows?.[0] ?? {}), [rows]);

  return (
    <div className="gis-sql">
      <div className="gis-sql-editor">
        <textarea
          ref={area}
          className="gis-sql-area"
          spellCheck={false}
          placeholder={sqlPlaceholder(schema)}
          value={sql}
          onChange={(event) => onChange(event.currentTarget.value, event.currentTarget.selectionStart)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
              event.preventDefault();
              void run();
            }
            if (event.key === "Escape") setSuggest(null);
          }}
        />
        {suggest ? (
          <ul className="gis-suggest">
            {suggest.items.map((item) => (
              <li key={item}>
                <button type="button" onMouseDown={() => accept(item)}>
                  {item}
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </div>

      <div className="gis-sql-bar">
        <label className="gis-check">
          <input
            type="checkbox"
            checked={asTable}
            onChange={(event) => setAsTable(event.currentTarget.checked)}
          />
          结果存为表
        </label>
        {asTable ? (
          <input
            className="gis-input gis-sql-name"
            value={tableName}
            onChange={(event) => setTableName(event.currentTarget.value)}
            placeholder="表名"
          />
        ) : null}
        <button type="button" className="gis-run gis-sql-run" disabled={busy} onClick={run}>
          {busy ? "执行中…" : "运行 ⌘↵"}
        </button>
      </div>

      {error ? <div className="gis-error">{error}</div> : null}
      {becameLayer ? (
        <div className="gis-sql-note">已生成图层 {tableName}</div>
      ) : null}

      {rows ? (
        rows.length === 0 ? (
          <div className="gis-empty">
            <p>没有返回行</p>
          </div>
        ) : (
          <div className="gis-table-wrap gis-sql-result">
            <table className="gis-table">
              <thead>
                <tr>
                  {columns.map((column) => (
                    <th key={column}>{column}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, 200).map((row, index) => (
                  <tr key={index}>
                    {columns.map((column) => (
                      <td key={column}>{formatValue(row[column])}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      ) : null}
    </div>
  );
}

function formatValue(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "number") return Number.isInteger(value) ? value.toLocaleString() : String(value);
  const text = typeof value === "object" ? JSON.stringify(value) : String(value);
  return text.length > 48 ? `${text.slice(0, 45)}…` : text;
}