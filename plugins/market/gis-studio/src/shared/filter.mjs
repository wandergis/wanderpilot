/**
 * 把「字段 关系 值」翻成 MapLibre 的 `filter` 表达式。
 *
 * 放在 MapLibre 的 filter 而不是 SQL 的 WHERE：改条件只影响渲染，瓦片不重建。
 * 过滤条件是人反复调的（试一个值不行再改），每次改完等一秒重出瓦片会让人放弃
 * 用它。
 *
 * 代价是 MVT 里只有瓦片带上的列能过滤 —— `tileColumns` 会按样式字段和过滤
 * 字段补列，所以这里不需要额外关心，但**换过滤字段会让瓦片失效**，那个由
 * main 侧判断。
 */

/** 哪些列当成数字比较。MVT 里的数值出来就是 number，不用转。 */
const compare = (op) => {
  switch (op) {
    case "=":
      return "==";
    case "!=":
      return "!=";
    case ">":
      return ">";
    case ">=":
      return ">=";
    case "<":
      return "<";
    case "<=":
      return "<=";
    default:
      return "==";
  }
};

/**
 * 值要不要当数字。
 *
 * MVT 里的数字就是 number，字符串比较 `"9" > "10"` 会得到 true —— 而人期望
 * 的是 9 < 10。所以能解析成数字就按数字比。
 */
function coerce(raw) {
  const text = String(raw ?? "").trim();
  if (text === "") return "";
  const n = Number(text);
  return Number.isFinite(n) ? n : text;
}

/**
 * @param {import("./types").LayerFilter | null | undefined} filter
 * @returns {unknown[] | null} MapLibre filter 表达式，null 表示不过滤
 */
export function layerFilter(filter) {
  if (!filter?.field) return null;
  const field = filter.field;

  if (filter.op === "in") {
    const values = String(filter.value ?? "")
      .split(",")
      .map((part) => coerce(part))
      .filter((part) => part !== "");
    if (values.length === 0) return null;
    return ["in", ["get", field], ["literal", values]];
  }

  if (filter.op === "contains") {
    /*
     * 子串匹配。
     *
     * 用 `index-of` 而不是 `in`：后者是「值在数组里」，对字符串没意义。
     * `index-of` 对非字符串返回 -1，所以数字列上用它只会全灭 ——
     * 但「包含」这个词本来就只对文本成立，人不会拿它去筛数字。
     */
    const needle = String(filter.value ?? "").toLowerCase();
    if (!needle) return null;
    return [">=", ["index-of", needle, ["downcase", ["to-string", ["get", field]]]], 0];
  }

  const value = coerce(filter.value);
  if (value === "") return null;
  return [compare(filter.op), ["get", field], value];
}

/**
 * 这个过滤是不是「等于空值」之类没意义的情况。
 *
 * 界面用它决定要不要提示「条件不完整」，别让人填了一半就以为生效了。
 */
export function filterIsIncomplete(filter) {
  if (!filter?.field) return true;
  if (filter.op === "in" || filter.op === "contains") return !String(filter.value ?? "").trim();
  return String(filter.value ?? "").trim() === "";
}