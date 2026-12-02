/**
 * 常驻 duckdb 进程。
 *
 * 不做「一次查询起一个进程」：实测单瓦片冷启动 260 ms、常驻 55 ms。一个视口
 * 20–40 个瓦片，冷启动就是 5–10 秒，拖动没法用。
 *
 * 协议：往 stdin 写一条语句，再写一个哨兵查询。读到哨兵的 JSON 就说明前面那条
 * 语句跑完了；这期间 stderr 上的内容就是它的错误。
 *
 * 为什么需要哨兵：`CREATE TABLE`、`SET` 这类语句成功时 stdout 什么都不打，
 * 而失败时 duckdb 把错误写到 **stderr**、stdout 同样是空的。两个都空就分不清
 * 成功还是失败。哨兵把「语句结束」变成一个可观测事件，答案就唯一了。
 *
 * 实测输出形状：
 *   成功       stdout  `[{"a":1}]`  一行一个 JSON 数组
 *   空结果     stdout  `[]`
 *   失败       stdout  无输出，stderr 是整段错误文本（且不会中断后续语句）
 */
import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, rename } from "node:fs/promises";
import { dirname, join } from "node:path";

/**
 * 进程启动后要跑的初始化语句。
 *
 * `geometry_always_xy` 不是可选项：DuckDB v2.0 里 `ST_Transform` 默认按源 CRS
 * 声明的轴序解读（EPSG:4326 是纬度在前），不开的话经纬度会反。v2.1 才改默认。
 */
const INIT_SQL = [
  "LOAD spatial",
  "SET geometry_always_xy = true",
  "SET threads = 8",
];

const SENTINEL = "__gis_done__";
const SENTINEL_SQL = `SELECT '${SENTINEL}' AS gis_sentinel`;
const QUERY_TIMEOUT_MS = 120_000;

/**
 * 会改数据的语句。
 *
 * 灌完一批数据之后马上 CHECKPOINT，把 WAL 合进主文件。不只是「省磁盘」：
 * 超时保护要 SIGKILL，而 SIGKILL 会让 WAL 里所有未合并的改动变成一次
 * 「回放失败」—— 那条 WAL 里可能带着 `ST_Transform`，而回放发生在 spatial
 * 被 LOAD 之前，于是整个库打不开，得把 WAL 挪走当备份，数据也就丢了。
 * 实测一次超时让整张表消失。
 *
 * CHECKPOINT 本身很便宜：100 万行的表 4ms。所以每写一次都做，不留长 WAL。
 */
const WRITES_DATA =
  /^\s*(?:CREATE|INSERT|UPDATE|DELETE|ALTER|DROP|COPY|TRUNCATE|CALL)\b/i;

/** 瓦片因为 zoom 变了而被丢弃。不是错误，调用方静默忽略。 */
export class StaleTileError extends Error {
  constructor() {
    super("stale");
    this.name = "StaleTileError";
    this.stale = true;
  }
}

export class DuckDbProcess {
  /** @param {{dbPath: string, log?: (level: string, message: string) => void}} options */
  constructor({ dbPath, log }) {
    this.dbPath = dbPath;
    this.log = log ?? (() => {});
    this.child = null;
    this.ready = false;
    this.buffer = "";
    this.pending = null;
    this.queue = [];
    this.busy = false;
    /** 正在重启时存着那个 Promise，多个并发查询共用同一次启动。 */
    this.restarting = null;
    /** 正在主动杀进程（超时）。exit 回调据此区分「自杀」和「崩了」。 */
    this.aborting = false;
    /** 每次视口变化 +1，用来丢掉旧 zoom 的瓦片任务。 */
    this.generation = 0;
    /**
     * 当前正在执行的那个 job —— `bumpGeneration` 靠它给在跑的任务挂
     * `abandoned`，让结果一回来就丢，而不是等它算完再丢。
     */
    this.current = null;
  }

  async start() {
    if (this.child) return;
    await mkdir(dirname(this.dbPath), { recursive: true });
    await this.#recoverWal();
    // 注意不能加 `-no-stdin`：那个参数的意思是「不读标准输入」，
    // 加了之后写进去的语句会被完全忽略，而且不报错。
    const exe = resolveDuckdb();
    const args = ["-json", this.dbPath];
    this.log("info", `duckdb 启动: ${exe} ${args.join(" ")}`);

    const child = spawn(exe, args, { stdio: ["pipe", "pipe", "pipe"] });
    this.child = child;

    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk) => this.#onStdout(chunk));

    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk) => {
      if (this.pending) this.pending.stderr += chunk;
    });

    child.on("exit", (code, signal) => {
      this.log("warn", `duckdb 退出 code=${code} signal=${signal}`);
      this.child = null;
      /*
       * 是我们自己杀的（超时）就别动 `ready`。
       *
       * 它表示「工作区可用」，而超时重启之后工作区照样可用 —— 下次 `query()`
       * 会把进程拉起来。置 false 的话 `main.mjs` 那 17 处守卫会立刻回
       * 「数据库未就绪」，看起来像坏了。
       */
      if (!this.aborting) this.ready = false;
      if (this.pending) {
        const pending = this.pending;
        this.pending = null;
        pending.reject(new Error(`duckdb 已退出（code=${code}）${pending.stderr.trim()}`));
      }
      // 队列里剩下的全部失败，否则它们会永远悬着。
      for (const job of this.queue.splice(0)) job.reject(new Error("duckdb 已退出"));
    });

    child.on("error", (error) => {
      this.log("error", `duckdb 启动失败: ${error.message}`);
      // 进程根本没起来，队列里等哨兵的语句永远不会有人回答。全部拒掉，
      // 否则 `start()` 里的 `await this.#exec(...)` 会一直挂着 —— 实测在
      // duckdb 不在 PATH 上时就是无限等待，插件激活直接卡死。
      this.child = null;
      this.ready = false;
      this.pending?.reject(error);
      this.pending = null;
      for (const job of this.queue.splice(0)) job.reject(error);
      this.startError = error;
    });

    const started = Date.now();
    try {
      for (const sql of INIT_SQL) await this.#exec(sql);
    } catch (error) {
      // 初始化失败就不要留着半个进程：它不会响应任何查询。
      await this.stop().catch(() => {});
      throw error;
    }
    this.ready = true;
    this.log("info", `duckdb 就绪（${Date.now() - started} ms）`);
  }

  /**
   * 处理上次异常退出留下的 WAL。
   *
   * WAL 回放发生在 duckdb 加载任何扩展之前，而 WAL 里可能有 `ST_Transform`
   * 这类调用 —— 回放时 spatial 还不在，于是整个库打不开：
   *
   *   Catalog Error: Failure while replaying WAL file: Scalar Function with name
   *   "st_transform" is not in the catalog, but it exists in the spatial extension.
   *
   * 这个错误不会自愈，也没法在打开前 LOAD 扩展。所以这里先探测：能正常打开
   * 就说明 WAL 是无害的（或者已经合并），保留；打不开就把 WAL 挪走当备份，
   * 让库至少还能用上次 CHECKPOINT 的状态起来。
   */
  async #recoverWal() {
    if (!existsSync(`${this.dbPath}.wal`)) return;
    const probe = spawnSync(resolveDuckdb(), ["-json", this.dbPath, "-c", "SELECT 1"], {
      encoding: "utf8",
      timeout: 20_000,
    });
    if (probe.status === 0) return;
    const detail = `${probe.stderr ?? ""}`.trim().split("\n")[0];
    const backup = `${this.dbPath}.wal.broken-${Date.now()}`;
    try {
      await rename(`${this.dbPath}.wal`, backup);
      this.log("warn", `WAL 无法回放，已挪到 ${backup}（${detail}）`);
    } catch (error) {
      this.log("error", `WAL 无法回放且挪不走: ${error.message}`);
    }
  }

  /**
   * 跑一条 SQL，返回行数组。
   *
   * `generation` 是 fence：任务真正轮到执行时，如果全局 generation 已经变了，
   * 直接丢弃。这样快速缩放时旧 zoom 的瓦片根本不进入计算，而不是算完再丢。
   */
  /**
   * @param {{ generation?: number, timeoutMs?: number, killOnTimeout?: boolean }} options
   *
   * `killOnTimeout: false` 给瓦片用 —— 一条瓦片卡住不值得把整个进程杀掉，
   * 那会连带打断正在跑的用户 SQL，还要重读一次库。让它自己跑完，结果丢掉。
   */
  query(sql, { generation, timeoutMs = QUERY_TIMEOUT_MS, killOnTimeout = true } = {}) {
    /*
     * 进程被杀过（超时）就先把新的拉起来。
     *
     * `#abortForTimeout` 只负责杀，不负责重启 —— 重启要读一次库、可能要处理
     * 残留的 WAL，是个慢操作，不该让那条超时的查询再等一次。放在下一次查询
     * 的入口做，用户看到的就只是「这一条慢了点」，而不是「工作台坏了」。
     */
    const ready = this.restarting ?? (this.child ? Promise.resolve() : this.#restart());
    return ready.then(
      () =>
        new Promise((resolve, reject) => {
          this.queue.push({
            sql,
            generation,
            timeoutMs,
            killOnTimeout,
            // 写操作跑完要 CHECKPOINT，见 #drain 里的说明。
            checkpoint: WRITES_DATA.test(sql),
            resolve,
            reject,
          });
          void this.#drain();
        }),
    );
  }

  /** 杀掉之后重新拉起。并发调用共用同一次启动。 */
  #restart() {
    if (this.restarting) return this.restarting;
    this.restarting = this.start()
      .then(() => {
        this.aborting = false;
      })
      .catch((error) => {
        this.log("error", `duckdb 重启失败: ${error.message}`);
        throw error;
      })
      .finally(() => {
        this.restarting = null;
      });
    return this.restarting;
  }

  /** 视口变化时调用：作废排队中的旧任务，并让新任务拿到新的 generation。 */
  bumpGeneration() {
    this.generation += 1;

    /*
     * 排队中的直接丢。这一步原来就有。
     */
    const stale = [];
    this.queue = this.queue.filter((job) => {
      if (job.generation !== undefined && job.generation < this.generation) {
        stale.push(job);
        return false;
      }
      return true;
    });
    for (const job of stale) job.reject(new StaleTileError());

    /*
     * **正在跑的那条也要立刻放弃，不等它算完。**
     *
     * 这是「快速缩放时前端 cancel」真正需要的那一半。原来只丢排队的，
     * 在跑的那条要自然结束 —— 一次缩放到下一个整数级，旧 zoom 的
     * 二十几个瓦片会一个一个算完，每一个都在等前面那个（#drain 串行），
     * 于是新 zoom 的瓦片排在几十条死任务后面。
     *
     * 现在：给它挂一个 `abandoned` 标记，`#exec` 每一行结果回来时检查，
     * 发现就 reject。**不杀进程** —— 瓦片查询很便宜，杀掉重读库更贵。
     * 让它多跑几毫秒，但调用方立刻拿到结果（StaleTileError → 前端重试）。
     *
     * 注意这不是「取消」的完整实现：DuckDB 那条 SQL 还会跑完，只是没人
     * 等它。真正的取消需要 `PRAGMA interrupt` 或者进程级信号，代价远大于
     * 收益 —— 一条瓦片最多几百毫秒。
     */
    if (this.current && this.current.generation !== undefined && this.current.generation < this.generation) {
      this.current.abandoned = true;
    }
    return this.generation;
  }

  async #drain() {
    if (this.busy) return;
    this.busy = true;
    try {
      while (this.queue.length > 0) {
        const job = this.queue.shift();
        if (job.generation !== undefined && job.generation < this.generation) {
          job.reject(new StaleTileError());
          continue;
        }
        try {
          this.current = job;
          const rows = await this.#exec(job.sql, job.timeoutMs, job.killOnTimeout);
          /*
           * 跑完才发现被作废了 —— 结果直接丢。
           *
           * 这就是「前端 cancel」落到后端的样子：SQL 已经跑完，但没人要了。
           * 判据在 `#exec` 的行回调里也有，那是为了尽早丢；这里兜底，
           * 因为最后一行之后不会再进回调。
           */
          if (job.abandoned) {
            job.reject(new StaleTileError());
            continue;
          }
          /*
           * 写操作落地就 CHECKPOINT。
           *
           * 放在这里而不是各个调用点：main / catalog 里有几十处 `db.query`，
           * 指望每处都记得调一次是不现实的，漏一处就留一段长 WAL —— 而长 WAL
           * 正是「超时 → SIGKILL → 回放失败 → 数据丢了」的成因。
           *
           * 失败不影响本次结果：数据已经在库里，只是没合并。下次还会再试。
           */
          if (job.checkpoint && !this.aborting) {
            try {
              await this.#exec("CHECKPOINT", 10_000);
            } catch (error) {
              this.log("warn", `CHECKPOINT 失败: ${error.message}`);
            }
          }
          job.resolve(rows);
        } catch (error) {
          job.reject(error);
        } finally {
          this.current = null;
        }
      }
    } finally {
      this.busy = false;
    }
  }

  #exec(sql, timeoutMs = QUERY_TIMEOUT_MS, killOnTimeout = true) {
    return new Promise((resolve, reject) => {
      const child = this.child;
      if (!child?.stdin?.writable) {
        reject(new Error("duckdb 未运行"));
        return;
      }

      /*
       * 超时不能只 `reject`。
       *
       * 那条 SQL 在 duckdb 里还在跑，`busy` 也还是 true —— 后面每一条查询都会
       * 排到它身后。实测：一条慢查询超时之后，紧接着一条 27ms 的查询也跟着报
       * 「查询超时」，再过一会儿整个工作台像死了。
       *
       * 所以超时等于**放弃这个进程**：杀掉，下一次查询前重新拉起来。
       * 优雅的 `stop()` 在这里不管用 —— 它先发 CHECKPOINT，而那会排在出事的
       * 查询后面继续等。
       */
      const timer = setTimeout(() => {
        if (this.pending?.sql !== sql) return;
        this.pending = null;
        reject(new Error(`查询超时（${timeoutMs} ms）: ${sql.slice(0, 120)}`));
        /*
         * 只有"长查询"才值得杀进程。
         *
         * 瓦片是高频短查询，杀掉进程的代价（打断用户 SQL、重读库、重放 WAL）
         * 远大于收益。让它跑完、结果丢掉，下一次请求自然会重新算。
         */
        if (killOnTimeout) this.#abortForTimeout();
      }, timeoutMs);

      this.pending = {
        sql,
        rows: [],
        stderr: "",
        resolve: (value) => {
          clearTimeout(timer);
          resolve(value);
        },
        reject: (error) => {
          clearTimeout(timer);
          reject(error);
        },
      };

      /*
       * 两条都必须带分号，一次写完。
       *
       * duckdb 的 CLI 按**分号**切语句，不是按行。少了分号，它会把下一行当成
       * 同一条语句的续行 —— `LOAD spatial` 后面跟 `SELECT '…'` 会解析成
       * `LOAD spatial SELECT …` 并报语法错误，而错误只在 stderr 上，调用方看到
       * 的却是「超时」。这是本次实现里唯一一个静默失败的地方。
       */
      child.stdin.write(`${ensureSemicolon(sql)}\n${SENTINEL_SQL};\n`);
    });
  }

  /**
   * 按**完整的 JSON 值**切，不按行切。
   *
   * `-json` 的输出是多行美化的数组：
   *
   *   [{"table_name":"x"},
   *   {"table_name":"y"}]
   *
   * 一行一个 JSON.parse 必然在两个半截上都失败，结果被当成「没有输出的语句」
   * 静默丢掉 —— 表在库里、查询能跑，但目录永远是空的。这就是那个 bug。
   *
   * 这里按括号深度扫描，切出完整的顶层 `[`/`{` 值。
   */
  #onStdout(chunk) {
    this.buffer += chunk;
    for (;;) {
      const start = this.#firstJsonStart();
      if (start < 0) return;
      if (start > 0) this.buffer = this.buffer.slice(start);
      const end = this.#jsonEnd(this.buffer);
      if (end < 0) return; // 还没收全，等下一块
      const text = this.buffer.slice(0, end + 1);
      this.buffer = this.buffer.slice(end + 1);
      this.#onValue(text);
    }
  }

  #firstJsonStart() {
    for (let i = 0; i < this.buffer.length; i += 1) {
      const ch = this.buffer[i];
      if (ch === "[" || ch === "{") return i;
      // 任何非空白的非 JSON 起始字符都跳过（CLI 的杂项输出）。
      if (ch !== "\n" && ch !== "\r" && ch !== " " && ch !== "\t") continue;
    }
    return -1;
  }

  /** 扫到与开头括号匹配的收尾位置；字符串里的括号不算。 */
  #jsonEnd(text) {
    const open = text[0];
    const close = open === "[" ? "]" : "}";
    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let i = 0; i < text.length; i += 1) {
      const ch = text[i];
      if (inString) {
        if (escaped) escaped = false;
        else if (ch === "\\") escaped = true;
        else if (ch === '"') inString = false;
        continue;
      }
      if (ch === '"') inString = true;
      else if (ch === "[" || ch === "{") depth += 1;
      else if (ch === "]" || ch === "}") {
        depth -= 1;
        if (depth === 0) return ch === close ? i : i;
      }
    }
    return -1;
  }

  #onValue(text) {
    const pending = this.pending;
    if (!pending) return;

    /*
     * 被作废了 —— 立刻 reject，不再累积行。
     *
     * 这是「快速缩放时前端 cancel」能真正省下工作的那一半。没有这一步的话，
     * 一个旧 zoom 的瓦片即使没人要了，也会把 7 万行结果全部收完才被丢掉。
     *
     * 注意 SQL 还在 duckdb 里跑 —— 这里只是不接它的输出。真正的取消要
     * `PRAGMA interrupt` 或者杀进程，代价远大于收益（瓦片最多几百毫秒）。
     */
    if (this.current?.abandoned) {
      /*
       * `this.pending = null` 之后，后续的行和哨兵都会被 `if (!pending) return`
       * 挡掉 —— 不需要额外的「丢弃模式」。下一条查询重新赋值 `pending`。
       *
       * 前提是**这一条**就是被作废的那条。`current` 只在 `#drain` 里设置，
       * 而 `#drain` 串行，所以不可能是别的。
       */
      this.pending = null;
      pending.reject(new StaleTileError());
      return;
    }

    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch {
      return;
    }

    const rows = Array.isArray(parsed) ? parsed : [parsed];
    // 哨兵到了：这条语句结束。
    if (rows.length === 1 && rows[0]?.gis_sentinel === SENTINEL) {
      this.pending = null;
      const error = pending.stderr.trim();
      if (error) pending.reject(new Error(error));
      else pending.resolve(pending.rows);
      return;
    }
    pending.rows.push(...rows);
  }

  /**
   * 超时后强杀进程。
   *
   * 不走 `stop()`：那个先 CHECKPOINT，而 CHECKPOINT 会排在卡住的那条查询后面，
   * 于是「杀进程」这件事本身也要等 —— 正是我们想逃开的那个等待。
   *
   * 直接 SIGKILL。代价是可能留一个 WAL，所以下一次 `start()` 要能处理残留
   * （`resolveWorkspace` 里已经有探测和挪走的逻辑）。
   */
  #abortForTimeout() {
    const child = this.child;
    this.child = null;
    /*
     * `ready` 故意保持 true。
     *
     * 它表达的是「这个工作区可用」，不是「此刻有进程在跑」。撑住这个区别很要紧：
     * `main.mjs` 里有 17 处 `if (!db?.ready)` 的守卫，一旦置 false，超时之后
     * 每条查询都会回「数据库未就绪」，用户看到的是工作台死了 —— 而实际上它
     * 只是在等重启。进程在不在由 `query()` 自己判断（`this.child`）。
     */
    this.pending = null;
    /*
     * 排队中的一并拒掉 —— 它们等的那个进程已经没了。
     *
     * 用 `splice(0)` 取走再拒，不要先循环再清空：那样同一批 job 会被拒两次，
     * 第二次是对一个已经 settled 的 Promise 调用 reject（无害但会掩盖真问题）。
     */
    for (const job of this.queue.splice(0)) {
      job.reject?.(new Error("上游查询超时，这一条没有执行"));
    }
    /*
     * 不碰 `busy`。它归 `#drain` 的 finally 管 —— 在这里置 false 会让下一轮
     * `#drain` 和当前这一轮并发跑，两条查询同时往同一个 stdin 写。
     * 进程被杀之后当前 `#exec` 会立刻失败返回，drain 自然退出并复位。
     */
    this.aborting = true;
    if (!child) {
      this.aborting = false;
      return;
    }
    try {
      child.kill("SIGKILL");
    } catch {
      /* 已经退出了 */
    }
    this.log("warn", "查询超时，已强制重启 duckdb（下一次查询会自动拉起）");
  }

  async stop() {
    const child = this.child;
    /*
     * 先 CHECKPOINT 再退。
     *
     * duckdb 把改动写进 `.wal`，下次打开时回放。回放发生在 `-cmd` 之前 ——
     * 也就是 spatial 还没 LOAD 的时候。于是任何一个经过异常退出的库，下次打开
     * 都会报 `Scalar Function st_transform is not in the catalog`，然后整个库
     * 打不开。实测复现过。
     *
     * CHECKPOINT 会把 WAL 合进主文件，正常关闭时就不留这个雷。
     */
    if (child && this.ready) {
      try {
        await this.#exec("CHECKPOINT", 10_000);
      } catch (error) {
        this.log("warn", `CHECKPOINT 失败: ${error.message}`);
      }
    }
    this.child = null;
    this.ready = false;
    if (!child) return;
    await new Promise((resolve) => {
      const done = () => resolve();
      child.once("exit", done);
      try {
        child.stdin?.end();
        child.kill("SIGTERM");
      } catch {
        resolve();
        return;
      }
      setTimeout(() => {
        try {
          child.kill("SIGKILL");
        } catch {
          /* 已经退出 */
        }
        resolve();
      }, 3000);
    });
  }
}

/** duckdb 的 CLI 按分号切语句：少了它就吞掉下一行。 */
function ensureSemicolon(sql) {
  const trimmed = sql.trim();
  return trimmed.endsWith(";") ? trimmed : `${trimmed};`;
}

/** 工作区数据库路径。一个工作区一个库，跟着项目目录走。 */
export function workspaceDbPath(workspaceDir) {
  return join(workspaceDir, ".gis", "workspace.duckdb");
}

/**
 * 找到可以执行的 duckdb。
 *
 * 应用启动时会把 `resources/runtime/bin` 放到 PATH 首位（`runtime.ts:131`），
 * 所以打包运行下 `duckdb` 直接可用。但插件也可能在别的宿主里跑（开发脚本、
 * 别的 Electron），那时 PATH 上没有 —— 于是再按相对路径找一遍随包分发的那个。
 *
 * 都找不到就返回 `"duckdb"`，让 spawn 抛出 ENOENT —— 错误信息里带着连接器自己
 * 的路径，比我们自己编一句「找不到 duckdb」有用。
 */
export function resolveDuckdb() {
  const exe = process.platform === "win32" ? "duckdb.exe" : "duckdb";
  const fromPath = (process.env.PATH ?? "")
    .split(process.platform === "win32" ? ";" : ":")
    .filter(Boolean)
    .map((dir) => join(dir, exe))
    .find((candidate) => existsSync(candidate));
  if (fromPath) return fromPath;

  // 插件的资源目录与应用的资源目录同级：…/Resources/plugins/… ↔ …/Resources/runtime/bin
  const resources = join(dirname(process.execPath), "..", "Resources");
  for (const candidate of [
    join(resources, "runtime", "bin", exe),
    join(process.cwd(), "resources", "runtime", "bin", exe),
    join(process.cwd(), "..", "..", "..", "resources", "runtime", "bin", exe),
  ]) {
    if (existsSync(candidate)) return candidate;
  }
  return exe;
}