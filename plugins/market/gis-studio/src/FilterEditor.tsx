/**
 * 图层属性过滤。
 *
 * 「只看这一类」是所有 GIS 工作流的第一步 —— 只看咖啡店、只看主干道、
 * 只看人口过千万的城市。没有它就得先跑一条 SQL 建新表，而这一步几乎每次
 * 都会做。
 *
 * 条件是「字段 关系 值」，翻成 MapLibre 的 filter 作用在渲染上：改条件不重建
 * 瓦片，所以滑杆/输入是即时的。代价是表达力有限，复杂条件还是走 SQL 面板。
 */
import { useEffect, useState } from "react";
import type { Layer, LayerFilter, PanelApi } from "./types";
import type { ColumnStat } from "./TablePanel";

const OPS: Array<{ value: LayerFilter["op"]; label: string }> = [
  { value: "=", label: "等于" },
  { value: "!=", label: "不等于" },
  { value: ">", label: "大于" },
  { value: ">=", label: "大于等于" },
  { value: "<", label: "小于" },
  { value: "<=", label: "小于等于" },
  { value: "contains", label: "包含" },
  { value: "in", label: "任一（逗号分隔）" },
];

export function FilterEditor({
  api,
  layer,
  onChange,
}: {
  api: PanelApi;
  layer: Layer;
  onChange: (filter: LayerFilter | null) => void;
}) {
  const current = layer.filter ?? null;
  const [field, setField] = useState(current?.field ?? "");
  const [op, setOp] = useState<LayerFilter["op"]>(current?.op ?? "=");
  const [value, setValue] = useState(current?.value ?? "");
  /** 这个字段有哪些取值 —— 文本列给几个候选，省得手打。 */
  const [samples, setSamples] = useState<string[]>([]);
  const [stats, setStats] = useState<ColumnStat | null>(null);

  const columns = (layer.columns ?? []).filter((c) => c !== layer.geomColumn && c !== "_gid");

  /*
   * 换了字段就取一次候选值。
   *
   * 用 `style.categories` 而不是另开一个 RPC：它本来就返回「这个字段有哪些值、
   * 各多少个」，正好是这里要的。重开一个接口只会多一份要维护的东西。
   */
  useEffect(() => {
    if (!field) {
      setSamples([]);
      setStats(null);
      return;
    }
    void api.rpc
      .invoke("style.categories", { table: layer.table, field })
      .then((result) => {
        const list = ((result as { categories?: Array<{ value: unknown }> }).categories ?? [])
          .map((item) => String(item.value))
          .slice(0, 40);
        setSamples(list);
      })
      .catch(() => setSamples([]));
    void api.rpc
      .invoke("table.stats", { table: layer.table })
      .then((result) => {
        const all = (result as { stats?: Record<string, ColumnStat> }).stats ?? {};
        setStats(all[field] ?? null);
      })
      .catch(() => setStats(null));
  }, [api, field, layer.table]);

  const apply = () => {
    if (!field || value.trim() === "") {
      onChange(null);
      return;
    }
    onChange({ field, op, value });
  };

  const clear = () => {
    setValue("");
    onChange(null);
  };

  const numeric = stats && stats.min !== null;

  return (
    <div className="gis-filter">
      <div className="gis-filter-row">
        <select
          className="gis-input gis-filter-field"
          value={field}
          onChange={(event) => {
            setField(event.currentTarget.value);
            // 换字段就清掉值 —— 上一格填的是另一个字段的东西，留着更容易出错。
            setValue("");
          }}
        >
          <option value="">不过滤</option>
          {columns.map((column) => (
            <option key={column} value={column}>
              {column}
            </option>
          ))}
        </select>

        {field ? (
          <select
            className="gis-input gis-filter-op"
            value={op}
            onChange={(event) => setOp(event.currentTarget.value as LayerFilter["op"])}
          >
            {OPS.filter((item) =>
              // 数值列上「包含」没有意义，文本列上「大于」也比较怪 —— 但只滤掉
              // 最离谱的那个，别替用户做太多决定。
              numeric ? item.value !== "contains" : item.value !== ">" &&
                  item.value !== ">=" && item.value !== "<" && item.value !== "<=",
            ).map((item) => (
              <option key={item.value} value={item.value}>
                {item.label}
              </option>
            ))}
          </select>
        ) : null}
      </div>

      {field ? (
        <div className="gis-filter-row">
          <input
            className="gis-input gis-filter-value"
            value={value}
            placeholder={op === "in" ? "用逗号分隔多个值" : "值"}
            onChange={(event) => setValue(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") apply();
            }}
          />
          <button type="button" className="gis-chip-mini" onClick={apply}>
            应用
          </button>
          <button type="button" className="gis-chip-mini" onClick={clear}>
            清除
          </button>
        </div>
      ) : null}

      {field && numeric && stats ? (
        <p className="gis-filter-range">
          范围 {formatNum(stats.min)} – {formatNum(stats.max)}
        </p>
      ) : null}
      {/*
        候选值做成可点的胶囊，不是一行「候选：a、b、c、d…」。
        原来那条提示里都是 `chinese_restaurant` 这种长值，四个拼起来 60 多个
        字符，在 255px 里必然折两行 —— 而折行之后它读起来像另一段说明文字，
        很难看出这些是"能点的东西"。胶囊点一下就填进输入框，也省掉手打。
      */}
      {samples.length > 0 && op !== "in" ? (
        <div className="gis-filter-samples">
          {samples.slice(0, 6).map((sample) => (
            <button
              key={sample}
              type="button"
              className={`gis-sample${value === sample ? " is-on" : ""}`}
              title={sample}
              onClick={() => {
                setValue(sample);
                onChange({ field, op, value: sample });
              }}
            >
              {sample}
            </button>
          ))}
          {samples.length > 6 ? <span className="gis-filter-range">+{samples.length - 6}</span> : null}
        </div>
      ) : null}
    </div>
  );
}

function formatNum(value: number | null): string {
  if (value === null) return "—";
  if (Math.abs(value) >= 1000) return value.toFixed(0);
  if (Number.isInteger(value)) return String(value);
  return value.toFixed(2);
}