# 插件市场

一个 registry 是一份 JSON，列出若干可安装的插件包。应用默认只读随包分发的那份
（`plugins/registry.json`）；配置了 `marketUrl` 之后，还会再去读一个远端的。

```
plugins/registry.json         随 app 分发，构建时由 scripts/build-market.mjs 回填
https://…/registry.json       远端，可选，任何静态托管都行
```

## 一份 registry 长什么样

```json
{
  "version": 1,
  "plugins": [
    {
      "id": "ssh-deck",
      "name": "SSH Deck",
      "description": "读取 ~/.ssh/config 的 SSH 主机管理。",
      "category": "developer",
      "version": "0.1.0",
      "apiVersion": "1.0",
      "minAppVersion": ">=0.1.0",
      "capabilities": ["fs", "agent", "ui"],
      "download": "https://example.com/packages/ssh-deck-0.1.0.zip",
      "sha256": "c7efb0d59ae1…",
      "size": 670030,
      "nls": { "zh-CN": { "name": "SSH Deck", "description": "…" } }
    }
  ]
}
```

### 字段

| 字段 | 必填 | 说明 |
|---|---|---|
| `id` | ✅ | `^[a-z0-9][a-z0-9._-]*$`，且必须和 zip 里 `plugin.json` 的 `id` 一致 |
| `name` | ✅ | 卡片标题 |
| `description` | ✅ | 一句话 |
| `path` | 二选一 | 随 app 分发的源目录，相对 app 根 |
| `download` | 二选一 | 打好的 zip：相对 `resources/market/` 的路径，或 `https://` 绝对地址 |
| `sha256` | 远端必填 | zip 的 sha256，安装前校验 |
| `size` | | 字节数，卡片显示用 |
| `version` | | 与 `plugin.json` 一致 |
| `apiVersion` | | 插件 API 的下限，见 [plugin-api.md](plugin-api.md) |
| `minAppVersion` | | 例如 `>=0.1.0` |
| `capabilities` | | 仅声明 `fs / agent / ui` 等已知值，未知值会被丢弃 |
| `category` | | 小写 slug（`developer`），界面文案走字典 |
| `keywords` | | 搜索用 |
| `nls` | | `{ "zh-CN": { name, description, category, changelog } }` |

### 规则

**`path` 和 `download` 只能有一个。** 同一件事有两种装法是道没有答案的题，
两条都填的条目会被跳过并记一条 note。

**远端 `download` 必须是 https。** 明文的 hash 校验保护的是字节，不是
「要不要装这些字节」这个决定。

**远端条目必须有 `sha256`。** 没有校验和的远端条目不是「弱一点的安装」，
是「完全没有完整性检查的安装」，会直接被拒绝。

**同 id 时随包分发的那份胜出。** 远端 registry 不能替换本 build 自带的条目 ——
否则一个 URL 就能悄悄改变已有条目的安装内容。远端只能**新增**。

## 贡献一个插件

一份插件 = 一个目录 + 一份 JSON。

```
plugins/market/<name>/
  plugin.json         运行时清单（宿主校验）
  market.json         上架信息：category / keywords / screenshots
  main.mjs            Node 半边（手写，或构建产物）
  src/                UI 源码
  README.md           必须是这一份 zip 里唯一能读到的东西
```

然后在 `plugins/registry.json` 里加一条 `path` 或 `download`。

**分类放在 `market.json` 而不是 `plugin.json`**：分类是上架属性，不是插件属性，
同一份代码在不同市场可以归不同类。`plugin.json` 是运行时契约。

### 打一个包

```bash
node scripts/build-market.mjs <name>
```

它做四件事：

1. 没有 `node_modules` 就 `npm ci`（锁文件在就用锁文件）
2. ui entry 指向 `dist/` 时先 `npm run build`
3. 调 `plugin-pack.mjs` 打包，它读 `main.mjs` 的运行时 import 决定带哪些依赖
4. 算 sha256 / size，**回填 `plugins/registry.json`**

第 4 步只覆盖构建能推导的字段（`version`、`apiVersion`、`download`、`sha256`、
`size`、`source`），手写的字段（`name`、`description`、`changelog`、`nls`）只在
缺失时填入 —— 重跑不会覆盖任何人工编辑。

`version` 和 `apiVersion` 是例外，会被覆盖：它们描述的是刚打出来的产物，
留着旧值会让一个条目里写着两个不同的包。

## 建一个远端市场

任何静态托管都行。目录结构：

```
index.json                 ← 就是上面那份 registry，文件名随意，配到 marketUrl 即可
packages/
  ssh-deck-0.1.0.zip
```

**zip 不要放进 Pages 仓库。** 它是二进制，git 只存字节不存差异 —— 改一行 CSS
就是一份全新的 650 KB，而历史里的旧版本永远删不掉。仓库 1 GB 软限到了只能重写
历史，所有 fork 的 hash 全废。

用 GitHub Releases 存 zip（单文件 2 GB、不占仓库、删掉就不存在了），
registry 里写 release asset 的**固定 URL**：

```
https://github.com/<owner>/<repo>/releases/download/v0.1.0/ssh-deck-0.1.0.zip
```

不要用 `releases/latest/download/…` —— 那个 URL 永远指向最新版，等发了 0.2.0，
registry 里 0.1.0 那条就会开始下载 0.2.0 的文件，而 sha256 还是旧的。

### 让 registry 自动更新

推荐**一个插件一份 JSON，聚合是生成物**：

```
plugins/<id>.json        ← 人只提交这一份，PR 里 30 行
        ↓ CI 聚合
registry.json            ← 生成，永不手工编辑
```

贡献者只改 `<id>.json`，CI 校验：

- `id` 格式合法
- 对应仓库存在且公开
- 最新 release 有这个 zip
- **zip 里 `plugin.json` 的 `id` 和文件名一致** ← 最容易错的一条
- 算 sha256 记进去

合并后重新生成 `registry.json`。这样「增加插件」和「更新 registry」是同一件事。

**sha256 存在 `<id>.json` 里，聚合只搬运不重算。** 每次重新下载计算会让聚合
不幂等 —— 同一个 commit 跑两遍产出不同的 registry。

## 配置远端

设置里 `marketUrl` 填 registry 的 URL，重启生效。留空则不联网 —— 默认就是空。

远端读失败不是错误：离线是常态，本地市场照常可用，原因写在日志里
（`[market] …`）。