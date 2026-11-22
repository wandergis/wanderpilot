---
name: data-analysis
description:
  Query CSV, Parquet, JSON or Excel files with SQL instead of writing a parsing
  script. Use when the user asks to analyse, filter, join, aggregate, summarise
  or convert a data file, answer a question about its contents, check column
  types or row counts, or produce a smaller extract from a large file.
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

## 什么时候会失败

- **列名写错**：错误 JSON 里 `error_subtype: COLUMN_NOT_FOUND` 带 `Candidate bindings`，
  照抄正确列名重试，不要换方法。
- **CSV 引号/分隔符怪**：`read_csv('f.csv', delim=';', quote='"', header=true)` 显式指定。
- **编码问题**：`read_csv('f.csv', encoding='utf-8')`。
- **找不到文件**：先 `ls` 确认真实路径，不要假设它就在当前目录。
- **Excel**：需要 `INSTALL excel; LOAD excel;` 然后 `read_xlsx('f.xlsx')`。

## 输出

- 用户要数字：直接给答案，不要贴整张表。
- 用户要文件：用 `COPY` 写 parquet 或 csv，然后告诉他路径。
- 用户要图表：先聚合到很小的结果集，再交给其他能力去画；**不要**把十万行原始数据拉进来自己算。
- 结果里有 `hash` 时，如果用户关心可复现，把 hash 带上。
