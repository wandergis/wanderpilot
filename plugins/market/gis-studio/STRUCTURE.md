# 目录结构

`src/` 分三层。混在一起的代价是**运行时白屏，构建不报错**。

```
src/
  server/   跑在插件 main 进程（Node）。碰文件、网络、DuckDB
  web/      跑在应用渲染进程。碰 DOM、React
  shared/   两边都 import。纯逻辑，不碰 node 也不碰 DOM
```

## 判断放哪

| 需要 | 放 |
|---|---|
| `node:fs` / `node:child_process` / duckdb / 网络 | `server/` |
| `document` / `window` / React 组件 | `web/` |
| 纯函数：颜色计算、格式化、类型定义 | `shared/` |

`shared/` 是最容易写错的：把「算颜色的函数」和「读配置文件」放进同一个文件，
web 那边一 import，面板加载就 `fileURLToPath is not a function`。

## 通信

- `web/` → `server/`：只能 `api.rpc.invoke("方法", 参数)`
- `server/` → `web/`：`ctx.rpc.handle("方法", fn)`
- `web/` 绝不能 `import "../server/xxx"` —— 会把 node 代码打进浏览器包

## 边界检查

```bash
node scripts/check-boundaries.mjs
# [boundaries] ✓ 27 个文件，三层边界干净
```

已挂进 `npm run build`，违规时构建直接失败。

## 关键文件

| 文件 | 层 | 干什么 |
|---|---|---|
| `main.mjs` | — | 插件入口，`activate(ctx)` |
| `src/server/duckdb.mjs` | server | DuckDB 子进程、串行队列、generation fence |
| `src/server/tiles.mjs` | server | MVT SQL 生成 |
| `src/server/cull.mjs` | server | 瓦片要素剔除（按「损失什么」建模） |
| `src/server/catalog.mjs` | server | 表 → 图层目录 |
| `src/server/sources.mjs` | server | 数据源视图 |
| `src/server/context.mjs` | server | 给 Agent 的上下文 |
| `src/web/panel.tsx` | web | mount 入口，抽屉路由 |
| `src/web/MapView.tsx` | web | MapLibre 实例、图层挂载、交互 |
| `src/shared/symbology.mjs` | shared | 色带 + 表达式生成 |
| `src/shared/types.ts` | shared | 两边共用的类型 |
