/**
 * 空间分析面板。
 *
 * 一次一个操作、一次一个参数表单 —— 不堆一堆复选框。结果落成新图层，
 * 所以「试一下」是安全的。
 */
import { useEffect, useState } from "react";
import type { Layer, PanelApi } from "../shared/types";

interface OperationParam {
  key: string;
  label: string;
  type: "number" | "layer" | "field" | "choice" | "text";
  default?: number | string;
  choices?: Array<{ value: string; label: string }>;
}

interface Operation {
  id: string;
  label: string;
  hint: string;
  params: OperationParam[];
}

export function AnalysisPanel({
  api,
  layers,
  activeTable,
  onDone,
}: {
  api: PanelApi;
  layers: Layer[];
  activeTable: string | null;
  onDone: (table: string) => void;
}) {
  const [operations, setOperations] = useState<Operation[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [params, setParams] = useState<Record<string, string | number>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void api.rpc
      .invoke("analysis.operations")
      .then((result) => {
        const list = (result as { operations: Operation[] }).operations ?? [];
        setOperations(list);
        setSelected((current) => current ?? list[0]?.id ?? null);
      })
      .catch(() => setOperations([]));
  }, [api]);

  const source = layers.find((l) => l.table === activeTable);
  const op = operations.find((candidate) => candidate.id === selected);

  useEffect(() => {
    if (!op) return;
    const next: Record<string, string | number> = {};
    for (const param of op.params) {
      if (param.type === "number") next[param.key] = Number(param.default ?? 0);
      else if (param.type === "layer") {
        next[param.key] = layers.find((l) => l.table !== activeTable)?.table ?? "";
      } else if (param.type === "choice") {
        next[param.key] = String(param.default ?? param.choices?.[0]?.value ?? "");
      } else if (param.type === "text") {
        next[param.key] = String(param.default ?? "");
      } else {
        next[param.key] = "";
      }
    }
    setParams(next);
  }, [op, layers, activeTable]);

  const run = async () => {
    if (!activeTable || !op) return;
    setBusy(true);
    setError(null);
    try {
      const result = (await api.rpc.invoke("analysis.run", {
        table: activeTable,
        op: op.id,
        params,
      })) as { table: string; rowCount: number; label: string };
      onDone(result.table);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (!source) {
    return (
      <div className="gis-empty">
        <p>先选一个图层</p>
        <span>分析要有源数据 —— 点上面的图层名再回来</span>
      </div>
    );
  }

  const fields = (source.columns ?? []).filter((c) => c !== source.geomColumn);
  const needsOther = op?.params.some((p) => p.type === "layer");

  return (
    <div className="gis-analysis">
      <div className="gis-analysis-head">
        <span className="gis-analysis-src">{source.label}</span>
        <span className="gis-analysis-rows">{source.rowCount ?? 0} 行</span>
      </div>

      <div className="gis-ops">
        {operations.map((candidate) => (
          <button
            key={candidate.id}
            type="button"
            className={`gis-op${selected === candidate.id ? " is-on" : ""}`}
            onClick={() => setSelected(candidate.id)}
            title={candidate.hint}
          >
            {candidate.label}
          </button>
        ))}
      </div>

      {op ? (
        <div className="gis-op-body">
          <p className="gis-op-hint">{op.hint}</p>

          {op.params.map((param) => (
            <label key={param.key} className="gis-op-field">
              <span>{param.label}</span>
              {param.type === "number" ? (
                <input
                  className="gis-input"
                  type="number"
                  value={String(params[param.key] ?? "")}
                  onChange={(event) =>
                    setParams((current) => ({ ...current, [param.key]: Number(event.currentTarget.value) }))
                  }
                />
              ) : param.type === "layer" ? (
                <select
                  className="gis-select"
                  value={String(params[param.key] ?? "")}
                  onChange={(event) =>
                    setParams((current) => ({ ...current, [param.key]: event.currentTarget.value }))
                  }
                >
                  <option value="">选择图层…</option>
                  {layers
                    .filter((l) => l.table !== activeTable && l.geomColumn)
                    .map((l) => (
                      <option key={l.table} value={l.table}>
                        {l.label}
                      </option>
                    ))}
                </select>
              ) : param.type === "choice" ? (
                <select
                  className="gis-select"
                  value={String(params[param.key] ?? "")}
                  onChange={(event) =>
                    setParams((current) => ({ ...current, [param.key]: event.currentTarget.value }))
                  }
                >
                  {(param.choices ?? []).map((choice) => (
                    <option key={choice.value} value={choice.value}>
                      {choice.label}
                    </option>
                  ))}
                </select>
              ) : param.type === "text" ? (
                <input
                  className="gis-input"
                  value={String(params[param.key] ?? "")}
                  onChange={(event) =>
                    setParams((current) => ({ ...current, [param.key]: event.currentTarget.value }))
                  }
                />
              ) : (
                <select
                  className="gis-select"
                  value={String(params[param.key] ?? "")}
                  onChange={(event) =>
                    setParams((current) => ({ ...current, [param.key]: event.currentTarget.value }))
                  }
                >
                  <option value="">选择字段…</option>
                  {fields.map((field) => (
                    <option key={field} value={field}>
                      {field}
                    </option>
                  ))}
                </select>
              )}
            </label>
          ))}

          {needsOther && layers.filter((l) => l.table !== activeTable && l.geomColumn).length === 0 ? (
            <p className="gis-op-warn">这个操作需要另一个图层，现在只有一个</p>
          ) : null}

          {error ? <div className="gis-error">{error}</div> : null}

          <button
            type="button"
            className="gis-run"
            disabled={busy || (needsOther && !params.other)}
            onClick={run}
          >
            {busy ? "计算中…" : `运行 ${op.label}`}
          </button>
        </div>
      ) : null}
    </div>
  );
}