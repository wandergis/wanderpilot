/**
 * 表预览。
 *
 * 只读，故意只读 —— 改数据走 SQL 或 Agent，界面不做第二套编辑路径。数字右对齐、
 * 等宽，这样列宽能对上，扫起来才知道哪一行是哪一行。
 */
import { useEffect, useState } from "react";
import type { PanelApi, TablePreview } from "./types";

export function TablePanel({ api, table }: { api: PanelApi; table: string | null }) {
  const [rows, setRows] = useState<Record<string, unknown>[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!table) {
      setRows([]);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    api.rpc
      .invoke("table.preview", { table, limit: 100 })
      .then((result) => {
        if (cancelled) return;
        setRows((result as TablePreview).rows ?? []);
      })
      .catch((err: Error) => {
        if (!cancelled) setError(err.message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [api, table]);

  if (!table) {
    return (
      <div className="gis-empty">
        <p>选一个图层看数据</p>
        <span>点上面的图层名，或者让 Agent 查完直接告诉你</span>
      </div>
    );
  }

  if (loading) return <div className="gis-loading">读取中…</div>;
  if (error) return <div className="gis-error">{error}</div>;
  if (rows.length === 0) return <div className="gis-empty"><p>这张表没有行</p></div>;

  const columns = Object.keys(rows[0]);

  return (
    <div className="gis-table-wrap">
      <table className="gis-table">
        <thead>
          <tr>
            {columns.map((column) => (
              <th key={column} className={isNumeric(rows, column) ? "is-num" : undefined}>
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={index}>
              {columns.map((column) => (
                <td key={column} className={isNumeric(rows, column) ? "is-num" : undefined}>
                  {formatValue(row[column])}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function isNumeric(rows: Record<string, unknown>[], column: string): boolean {
  const sample = rows.slice(0, 5).map((row) => row[column]);
  return sample.length > 0 && sample.every((v) => typeof v === "number");
}

function formatValue(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "number") {
    return Number.isInteger(value) ? String(value) : value.toFixed(4).replace(/0+$/, "").replace(/\.$/, "");
  }
  if (typeof value === "object") {
    const text = JSON.stringify(value);
    return text.length > 60 ? `${text.slice(0, 57)}…` : text;
  }
  const text = String(value);
  return text.length > 60 ? `${text.slice(0, 57)}…` : text;
}