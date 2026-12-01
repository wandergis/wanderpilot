/**
 * 数据管理面板。
 *
 * 专业 GIS 的属性表不是「看一眼数据」，而是「在这上面干活」：排序找最大值、
 * 筛选看某个区域、翻页扫全表、按列统计。这四件事都要有。
 *
 * 故意仍然只读 —— 改数据走 SQL 或 Agent。界面做第二套编辑路径会让「界面能改」
 * 和「SQL 能改」变成两套语义，而它们迟早会不一致。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { PanelApi, TablePreview } from "./types";

interface ColumnInfo {
  name: string;
  type: string;
  geometry: boolean;
}

interface ColumnStat {
  min: number | null;
  max: number | null;
  avg: number | null;
  median: number | null;
  stddev: number | null;
  count: number;
}

const PAGE = 100;

export function TablePanel({ api, table }: { api: PanelApi; table: string | null }) {
  const [rows, setRows] = useState<Record<string, unknown>[]>([]);
  const [schema, setSchema] = useState<ColumnInfo[]>([]);
  const [stats, setStats] = useState<Record<string, ColumnStat>>({});
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [orderBy, setOrderBy] = useState<{ column: string; dir: "ASC" | "DESC" } | null>(null);
  const [search, setSearch] = useState("");
  const [where, setWhere] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [showStats, setShowStats] = useState(false);
  /** 搜索输入防抖，不然每敲一个字查一次库。 */
  const debounce = useRef<number | undefined>(undefined);

  useEffect(() => {
    setOffset(0);
    setOrderBy(null);
    setSearch("");
    setWhere("");
    setStats({});
  }, [table]);

  const loadSchema = useCallback(async () => {
    if (!table) return;
    try {
      const result = (await api.rpc.invoke("table.schema", { table })) as { columns: ColumnInfo[] };
      setSchema(result.columns ?? []);
    } catch {
      setSchema([]);
    }
  }, [api, table]);

  const loadRows = useCallback(async () => {
    if (!table) return;
    setLoading(true);
    setError(null);
    try {
      const result = (await api.rpc.invoke("table.preview", {
        table,
        limit: PAGE,
        offset,
        orderBy,
        search,
        where,
      })) as TablePreview & { total: number };
      setRows(result.rows ?? []);
      setTotal(result.total ?? 0);
    } catch (err) {
      setError((err as Error).message);
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [api, table, offset, orderBy, search, where]);

  useEffect(() => {
    void loadSchema();
  }, [loadSchema]);

  useEffect(() => {
    void loadRows();
  }, [loadRows]);

  const loadStats = useCallback(async () => {
    if (!table) return;
    try {
      const result = (await api.rpc.invoke("table.stats", { table })) as {
        stats: Record<string, ColumnStat>;
      };
      setStats(result.stats ?? {});
    } catch {
      setStats({});
    }
  }, [api, table]);

  useEffect(() => {
    if (showStats) void loadStats();
  }, [showStats, loadStats]);

  const onSearch = (value: string) => {
    setSearch(value);
    setOffset(0);
    window.clearTimeout(debounce.current);
    debounce.current = window.setTimeout(() => void loadRows(), 260);
  };

  const toggleSort = (column: string) => {
    setOffset(0);
    setOrderBy((current) => {
      if (current?.column !== column) return { column, dir: "ASC" };
      if (current.dir === "ASC") return { column, dir: "DESC" };
      return null;
    });
  };

  const columns = useMemo(() => schema.filter((c) => !c.geometry), [schema]);
  const shown = useMemo(
    () => (columns.length ? columns.map((c) => c.name) : Object.keys(rows[0] ?? {})),
    [columns, rows],
  );

  if (!table) {
    return (
      <div className="gis-empty">
        <p>选一个图层看数据</p>
        <span>点上面的图层名，或者让 Agent 查完直接告诉你</span>
      </div>
    );
  }

  const page = Math.floor(offset / PAGE) + 1;
  const pages = Math.max(Math.ceil(total / PAGE), 1);

  return (
    <div className="gis-table-panel">
      <div className="gis-table-bar">
        <input
          className="gis-input gis-table-search"
          placeholder="在表里搜…"
          value={search}
          onChange={(event) => onSearch(event.currentTarget.value)}
        />
        <button
          type="button"
          className={`gis-chip-mini${showStats ? " is-on" : ""}`}
          onClick={() => setShowStats((v) => !v)}
          title="显示数值列统计"
        >
          统计
        </button>
      </div>

      <FilterBar
        value={where}
        onApply={(next) => {
          setWhere(next);
          setOffset(0);
        }}
        columns={chosen(columns)}
      />

      {error ? <div className="gis-error">{error}</div> : null}

      <div className="gis-table-wrap">
        <table className="gis-table">
          <thead>
            <tr>
              <th className="gis-rownum">#</th>
              {shown.map((column) => (
                <th
                  key={column}
                  className={`${isNumeric(stats, column) ? "is-num" : ""}${
                    orderBy?.column === column ? " is-sorted" : ""
                  }`}
                  onClick={() => toggleSort(column)}
                  title={`${column}（${typeOf(schema, column)}）`}
                >
                  <span className="gis-th-inner">
                    {column}
                    {orderBy?.column === column ? (
                      <span className="gis-sort">{orderBy.dir === "ASC" ? "↑" : "↓"}</span>
                    ) : null}
                  </span>
                </th>
              ))}
            </tr>
            {showStats ? (
              <tr className="gis-stats-row">
                <th />
                {shown.map((column) => (
                  <th key={column} className={isNumeric(stats, column) ? "is-num" : undefined}>
                    {formatStat(stats[column])}
                  </th>
                ))}
              </tr>
            ) : null}
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={shown.length + 1} className="gis-table-loading">
                  读取中…
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={shown.length + 1} className="gis-table-loading">
                  没有符合条件的行
                </td>
              </tr>
            ) : (
              rows.map((row, index) => (
                <tr key={index}>
                  <td className="gis-rownum">{offset + index + 1}</td>
                  {shown.map((column) => (
                    <td key={column} className={isNumeric(stats, column) ? "is-num" : undefined}>
                      {formatValue(row[column])}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <div className="gis-table-foot">
        <span className="gis-foot-count">
          {total.toLocaleString()} 行
          {rows.length ? ` · 第 ${offset + 1}–${offset + rows.length}` : ""}
        </span>
        <div className="gis-pager">
          <button
            type="button"
            className="gis-chip-mini"
            disabled={offset === 0}
            onClick={() => setOffset(Math.max(offset - PAGE, 0))}
          >
            ‹
          </button>
          <span className="gis-page-num">
            {page} / {pages}
          </span>
          <button
            type="button"
            className="gis-chip-mini"
            disabled={offset + PAGE >= total}
            onClick={() => setOffset(offset + PAGE)}
          >
            ›
          </button>
        </div>
      </div>
    </div>
  );
}

/** 手写筛选条件。收起来，不占地方，但需要的时候在。 */
function FilterBar({
  value,
  onApply,
  columns,
}: {
  value: string;
  onApply: (next: string) => void;
  columns: string[];
}) {
  const [draft, setDraft] = useState(value);
  const [open, setOpen] = useState(false);

  useEffect(() => setDraft(value), [value]);

  return (
    <div className={`gis-filter${open ? " is-open" : ""}`}>
      <button type="button" className="gis-filter-toggle" onClick={() => setOpen((v) => !v)}>
        {value ? `筛选：${value}` : "筛选条件"}
      </button>
      {open ? (
        <div className="gis-filter-body">
          <input
            className="gis-input"
            placeholder="SQL 条件，例如 pop > 1000 AND name LIKE '北%'"
            value={draft}
            onChange={(event) => setDraft(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                onApply(draft);
                setOpen(false);
              }
            }}
          />
          <div className="gis-filter-actions">
            <button
              type="button"
              className="gis-chip-mini"
              onClick={() => {
                setDraft("");
                onApply("");
                setOpen(false);
              }}
            >
              清除
            </button>
            <button
              type="button"
              className="gis-chip-mini is-primary"
              onClick={() => {
                onApply(draft);
                setOpen(false);
              }}
            >
              应用
            </button>
          </div>
          {columns.length ? (
            <div className="gis-filter-cols">可用字段：{columns.join(", ")}</div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function chosen(columns: ColumnInfo[]): string[] {
  return columns.map((c) => c.name);
}

function typeOf(schema: ColumnInfo[], column: string): string {
  return schema.find((c) => c.name === column)?.type ?? "";
}

function isNumeric(stats: Record<string, ColumnStat>, column: string): boolean {
  return Boolean(stats[column]);
}

function formatStat(stat: ColumnStat | undefined): string {
  if (!stat) return "";
  return `${formatValue(stat.min)} – ${formatValue(stat.max)} · μ${formatValue(stat.avg)}`;
}

function formatValue(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "number") {
    if (Number.isInteger(value)) return value.toLocaleString();
    return value.toFixed(3).replace(/\.?0+$/, "");
  }
  if (typeof value === "object") {
    const text = JSON.stringify(value);
    return text.length > 60 ? `${text.slice(0, 57)}…` : text;
  }
  const text = String(value);
  return text.length > 60 ? `${text.slice(0, 57)}…` : text;
}