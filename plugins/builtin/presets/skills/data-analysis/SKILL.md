---
name: data-analysis
description:
  Query CSV, Parquet, JSON, Excel or GeoParquet files with SQL instead of
  writing a parsing script. Use when the user asks to analyse, filter, join,
  aggregate, summarise or convert a data file, answer a question about its
  contents, check column types or row counts, read from a URL or S3/OSS bucket,
  work with geographic data, or produce a smaller extract from a large file.
---

# 数据分析

本机装了 `duckdb`，在 PATH 上。**不要写 Python 脚本，不要用 pandas，不要自己写解析器。**
把问题写成 SQL，交给 duckdb。它读取 CSV/Parquet/JSON 不需要先导入，也不需要建表。

## 一律加 `-agent`

```bash
duckdb -agent -c "SELECT region, sum(amount) FROM read_csv('sales.csv') GROUP BY 1"
```

`-agent` 是 duckdb 为 AI 调用准备的模式，不加会拿到 box-drawing 表格，加了才拿到你能高效
读的东西：

| 关闭 `-agent` | 打开 `-agent` |
|---|---|
| `┌──────┬────────┐` 线条表格 | `\| id:BIGINT \| name:VARCHAR \|` markdown + 类型 |
| 错误是给人看的多行文本 | 错误是 JSON，带 `error_subtype` 和候选列名 |
| 10 万行全部打印 | 前 20 + 后 20 行，附 `hash`，约 500 字节 |

最后一条最重要：不加 `-agent` 时大结果会占满上下文，加了它 duckdb 自己截断。**不要用
`| head` 之类的 shell 方式限制输出** —— 那会切坏表格，也让 hash 失效。要更多行用
`.maxrows`，要完整结果写成文件。

## 常用写法

直接查文件，不建表：

```bash
duckdb -agent -c "SELECT * FROM read_csv('data.csv') LIMIT 5"
duckdb -agent -c "SELECT * FROM 'data.parquet' LIMIT 5"
duckdb -agent -c "SELECT * FROM read_json_auto('data.json') LIMIT 5"
```

先看结构再写查询，不要猜列名：

```bash
duckdb -agent -c "DESCRIBE SELECT * FROM read_csv('data.csv')"
```

多文件、目录、通配都可以：

```bash
duckdb -agent -c "SELECT count(*) FROM read_csv('logs/*.csv')"
```

## 多步骤：用数据库文件，不要串管道

一步以上的分析，把中间结果落进 `.db` 文件。每步是独立进程，互不依赖内存：

```bash
duckdb work.db -c "CREATE TABLE s AS SELECT * FROM read_csv('sales.csv');"
duckdb -agent work.db -c "SELECT region, sum(amount) FROM s GROUP BY 1;"
duckdb work.db -c "COPY (SELECT * FROM s WHERE amount > 100) TO 'big.parquet' (FORMAT PARQUET);"
```

状态在磁盘上，某一步失败重跑那一步就行。这比写在脚本里的变量更稳。

## 扩展：已经预加载，直接用

随应用提供的扩展：`json`、`parquet`、`icu`（这三种本来就在库里）、**`httpfs`**（HTTP /
S3 / OSS 远程文件）、**`spatial`**（GeoParquet、空间谓词、坐标系转换）。

`httpfs` 和 `spatial` 由 `duckdb` 的启动脚本自动 `LOAD`，**你不用写 `LOAD`，也不要写**：

```bash
duckdb -agent -c "SELECT count(*) FROM 's3://bucket/key.parquet'"
duckdb -agent -c "SELECT ST_AsText(geom) FROM 'buildings.parquet' LIMIT 3"
```

如果真遇到 `Table Function ... exists in the spatial extension` 这种报错，说明不在应用
环境里（比如用户自己开的终端用的是别的 duckdb）。照错误提示补 `LOAD spatial;` 即可。

### 没有预装的扩展

需要时自己装，装一次就留下：

```bash
duckdb -c "INSTALL excel; LOAD excel;"       # xlsx
```

**`h3` 和 `geography` 现在装不了。** 它们在社区仓库，而社区还没发布 DuckDB 2.x 的构建
（1.5.0 有，2.0.x 返回 404）。如果 `LOAD h3` 报错，先试一次
`INSTALL h3 FROM community` —— 社区上架后它就能装上，届时重试即可。

在它上架之前，遇到六边形网格（H3）或 S2 球面几何的需求，**直说这个限制，不要假装能装**。
`spatial` 能覆盖一部分：GeoParquet 读写、`ST_*` 空间函数、坐标系转换。

## 远程文件与对象存储

`LOAD httpfs` 之后，URL 和 S3 路径可以当本地文件用：

```bash
duckdb -agent -c "LOAD httpfs; SELECT * FROM read_csv('https://example.com/data.csv') LIMIT 5"
duckdb -agent -c "LOAD httpfs; SELECT count(*) FROM 's3://bucket/path/*.parquet'"
```

- 公开桶直接读。私有桶要先 `CREATE SECRET`（见 `references/s3-explore.md`）。
- 阿里云 OSS 走 S3 兼容端点，需要 `ENDPOINT` / `URL_STYLE 'path'` / `REGION`。
- 远程大文件也只读需要的列和行 —— 别 `SELECT *` 拉整个桶。

## 参考文档

正文够日常用。遇到下面这些再读对应文件，**不要一次全读**：

| 文件 | 什么时候读 |
|---|---|
| `references/query.md` | 想用 DuckDB 的 Friendly SQL 惯用法（`GROUP BY ALL`、`COLUMNS(*)`、`QUALIFY`） |
| `references/read-file.md` | CSV 引号/分隔符/编码怪，类型推断出错，要覆盖 schema |
| `references/convert-file.md` | 文件格式互转，压缩，分区写出 |
| `references/attach-db.md` | 多库 attach、跨库 join、持久化会话 |
| `references/s3-explore.md` | 私有桶凭据、`CREATE SECRET`、分页列举 |
| `references/duckdb-docs.md` | 要查某个函数或语法的官方说明 |
| `references/spatial.md` | GeoParquet、`ST_*` 函数、坐标系转换；配套 `references/spatial/` |

这些文件是从上游 [duckdb-skills](https://github.com/duckdb/duckdb-skills)（MIT）整理来的。
它原本是给 Claude Code 的 slash command 写的，流程里提到「找 state 文件」「委派给
install-duckdb」这类我们这里不成立的步骤 —— **以本文为准**，参考文档里只取 DuckDB 知识本身。

## 什么时候会失败

- **列名写错**：错误 JSON 里 `error_subtype: COLUMN_NOT_FOUND` 带 `Candidate bindings`，
  照抄正确列名重试，不要换方法。
- **CSV 引号/分隔符怪**：`read_csv('f.csv', delim=';', quote='"', header=true)` 显式指定。
- **编码问题**：`read_csv('f.csv', encoding='utf-8')`。
- **找不到文件**：先 `ls` 确认真实路径，不要假设它就在当前目录。
- **Excel**：`INSTALL excel; LOAD excel;` 然后 `read_xlsx('f.xlsx')`。

## 输出

- 用户要数字：直接给答案，不要贴整张表。
- 用户要文件：用 `COPY` 写 parquet 或 csv，然后告诉他路径。
- 用户要图表：先聚合到很小的结果集，再交给其他能力去画；**不要**把十万行原始数据拉进来自己算。
- 结果里有 `hash` 时，如果用户关心可复现，把 hash 带上。