/**
 * GIS 工作台的代码模式。
 *
 * 为什么要有它：7 个工具是「一次一问」。一个真实任务往往是
 * 「查出每个街区咖啡店数量 → 找出最多的前 5 个 → 逐个飞过去看 → 挑一个放大」，
 * 走工具要四五个来回，每一轮都带着完整的工具描述和上下文。脚本一次就能写完，
 * 中间结果留在脚本里，不用在对话里来回搬。
 *
 * ## 脚本在哪跑
 *
 * 在**插件 main 进程**里，用 `new Function` 包一层 async 函数。不是浏览器 ——
 * 所以脚本拿不到 DOM，也拿不到 MapLibre 实例。
 *
 * 这带来一个必须处理的差异：**地图 API 只在面板侧**（MapLibre 跑在那儿）。
 * 所以 `gis.map.*` 不是直接调用，是一组 RPC 代理，由面板执行完再回传结果。
 * 脚本作者不用感知这件事 —— `await gis.map.flyTo(...)` 和本地调用写起来一样。
 *
 * ## 为什么不是更狠的隔离
 *
 * `vm` 模块能做得更严，但它在这个进程里也拦不住 `process.exit` 这类东西，
 * 而代价是 `import()` 和现代语法全废。这里的信任级别和 `gis_sql` 相同 ——
 * 能跑任意 SQL 的脚本，本来就能做任何事。**不假装隔离，如实标注信任级别。**
 */

/** 脚本能拿到的 SDK 版本。加字段是兼容的，删字段要升它。 */
export const CODEMODE_API = "1";

/**
 * 跑一段脚本。
 *
 * @param {string} source 脚本正文。可以 `return`，返回值会原样回给 Agent。
 * @param {object} deps  宿主注入的能力（query / map / state / log 等）。
 * @returns {Promise<{ok: boolean, value?: unknown, error?: string, logs: string[]}>}
 */
export async function runScript(source, deps) {
  const logs = [];
  const text = String(source ?? "");
  if (!text.trim()) return { ok: false, error: "脚本是空的", logs };

  const sdk = buildSdk(deps, (line) => {
    logs.push(line);
    // 只留最近 200 行。一个 `while` 里打日志能把内存吃光。
    if (logs.length > 200) logs.shift();
  });

  let fn;
  try {
    /*
     * `new Function` 而不是 `eval`：`eval` 在当前作用域里跑，能摸到 `deps`、
     * `logs` 这些闭包变量。`new Function` 只看得见显式传入的参数。
     *
     * 包成 async 是为了让脚本能 `await` —— 几乎每个操作都是异步的，
     * 逼用户写 Promise 链会让这个功能没人用。
     */
    fn = new Function(
      "gis",
      `"use strict"; return (async () => {${text}\n})();`,
    );
  } catch (error) {
    return { ok: false, error: `语法错误: ${error.message}`, logs };
  }

  try {
    const value = await fn(sdk);
    return { ok: true, value: serialize(value), logs };
  } catch (error) {
    return {
      ok: false,
      error: String(error?.stack ? String(error.stack).split("\n").slice(0, 4).join("\n") : error),
      logs,
    };
  }
}

/** 返回值要能过 JSON。拿不动的东西（函数、循环引用）换成人能读的文字。 */
function serialize(value) {
  if (value === undefined) return null;
  try {
    return JSON.parse(JSON.stringify(value));
  } catch {
    return String(value);
  }
}

function buildSdk(deps, log) {
  const { query, map: mapCall, state, exportTable, runAnalysis, importFile: doImport } = deps;

  return {
    /** 名字和版本，脚本可以据此判断能力。 */
    api: CODEMODE_API,

    /**
     * 跑 SQL，直接拿行数组。
     *
     * 和 `gis_sql` 工具的区别：那个返回给人看的表格文本，这个返回**结构化数据**，
     * 脚本能接着算。`await gis.sql("select …")` 是最常用的一行。
     */
    async sql(text) {
      const rows = await query(String(text));
      log(`sql → ${rows.length} 行`);
      return rows;
    },

    /**
     * 只要第一行。查单个聚合值时省掉 `[0]`。
     *
     * `const n = await gis.sqlOne("select count(*) n from t")` → `{n: 12680}`
     */
    async sqlOne(text) {
      const rows = await query(String(text));
      return rows[0] ?? null;
    },

    /** 当前工作台的完整状态：图层、视口、选中集。 */
    async snapshot() {
      return state();
    },

    /** 有哪些表。 */
    async tables() {
      const rows = await query("select table_name from duckdb_tables() order by 1");
      return rows.map((r) => r.table_name);
    },

    /** 一个图层的行数，不传表名就返回全部。 */
    async count(table) {
      if (!table) {
        const names = await this.tables();
        const out = {};
        for (const name of names) {
          const row = await query(`select count(*) as n from "${name}"`);
          out[name] = Number(row[0]?.n ?? 0);
        }
        return out;
      }
      const row = await query(`select count(*) as n from "${String(table)}"`);
      return Number(row[0]?.n ?? 0);
    },

    /**
     * 跑一个空间分析，返回结果表名。
     *
     * `await gis.analyze("demo_places", "spatialjoin", {other: "demo_districts",
     *   predicate: "within"})` → `"demo_places_spatialjoin"`
     */
    async analyze(table, op, params = {}) {
      const result = await runAnalysis({ table, op, params });
      log(`analyze ${op} → ${result.table} (${result.rowCount} 行)`);
      return result.table;
    },

    /** 导入一个文件，返回表名。 */
    async import(path, table, label) {
      const result = await doImport({ path, table, label });
      return result.table ?? table;
    },

    /** 把 SQL 结果存成表（并成图层）。 */
    async toTable(name, sql) {
      const result = await exportTable({ sql, table: String(name) });
      log(`导出 ${name} (${result.rowCount} 行)`);
      return result.table ?? name;
    },

    /**
     * 地图控制。
     *
     * 每一项都是 RPC 代理 —— MapLibre 在面板进程里，这里只能发指令过去。
     * 返回值是面板执行完的实际结果，所以 `await` 之后就能读。
     */
    map: {
      /** 飞过去。`gis.map.flyTo(116.4, 39.9, 13)` */
      async flyTo(lng, lat, zoom) {
        return mapCall("flyTo", { center: [Number(lng), Number(lat)], zoom: zoom === undefined ? undefined : Number(zoom) });
      },
      /** 立刻跳（不带动画）。循环里用这个，`flyTo` 每次都等动画会很慢。 */
      async jumpTo(lng, lat, zoom) {
        return mapCall("jumpTo", { center: [Number(lng), Number(lat)], zoom: zoom === undefined ? undefined : Number(zoom) });
      },
      /** 缩放到某个范围。`gis.map.fitBounds([116.1, 39.6, 116.8, 40.2])` */
      async fitBounds(bounds, padding = 24) {
        return mapCall("fitBounds", { bounds, padding: Number(padding) });
      },
      /** 当前视口。 */
      async view() {
        return mapCall("getViewport", {});
      },
      /** 打开/关掉某个图层的显示。 */
      async setVisible(layerId, visible) {
        return mapCall("setVisible", { layerId: String(layerId), visible: visible !== false });
      },
      /** 改图层样式（部分字段合并）。 */
      async setStyle(layerId, patch) {
        return mapCall("setStyle", { layerId: String(layerId), patch });
      },
      /** 截图，返回 data URL —— 脚本里可以存文件或者直接回给 Agent 看。 */
      async screenshot() {
        return mapCall("screenshot", {});
      },
    },

    /** `console.log` 的等价物，输出会随结果一起回给 Agent。 */
    log: (...args) => log(args.map((a) => (typeof a === "string" ? a : JSON.stringify(a))).join(" ")),
  };
}