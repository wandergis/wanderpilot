# 开发循环

一步一步来。**每一步都在真实面板里看结果。**

## 第一步：写出能加载的最小版本

`plugin.json` + 一个 `mount()`，里面先只渲染一行文字。不用好看，先让它出现。

```js
export function mount(root) {
  root.textContent = "hello from my plugin";
  return () => { root.innerHTML = ""; };
}
```

## 第二步：装上之前先跑一遍检查

技能自带一个检查脚本，装之前就能查出大部分会让插件加载失败的错：

```bash
node <技能目录>/scripts/plugin-check.mjs <你的插件目录>
```

它自己带着 API 成员名的快照（`scripts/api-surface.json`），**不需要宿主仓库、
不需要 `tsx`、不需要装任何依赖**。

查的是那些只有装进去、打开面板才会暴露的问题：

| 检查 | 不查会怎样 |
| --- | --- |
| `entry` 指向的文件存在 | 面板上一行红字，你得回去找哪个路径写错了 |
| `entry` 是能跑的 JS（不是 `.tsx` 源码） | `Failed to fetch dynamically imported module` |
| `api.ui` / `ctx.ui` 上的成员名存在 | 运行到那一句才 `undefined is not a function` |
| UI 入口真的 `export` 了 `mount` | `does not provide an export named 'mount'` |
| `main.mjs` 真的 `export` 了 `activate` | 命令和工具都不注册，没有任何报错 |
| `plugin.nls.json` 的 key 覆盖所有语言 | 用户看到 `%command.start%` |

报错会指出文件、行号和正确的成员名。几秒钟，比装上去再排查快得多。

宿主装的时候还会跑一遍完整的清单校验（schema、重复 id、自依赖）—— 脚本查的是它
**不查**的那些，两者互补。

## 第三步：装上

```
plugin_install("<插件目录>")
```

面板出现在你声明的位置上（`right.panel` 就在右侧，`chat.aside` 就在对话旁边）——
**这时候你已经有了真实的容器宽度、真实的主题、真实的相邻面板**，后面所有判断都以
它为准。

没出现的话，看那个红色虚线框里的原文，或 `plugin_logs`。

**你不需要做任何事去把它打开。** `plugin_reload` 成功之后会自动把该插件的面板切到
前台，返回里会写 `Brought its panel "…" to the front.`

## 第四步：每加一块就看一次

加列表 → `plugin_reload` → 看。加筛选 → `plugin_reload` → 看。

一次只改一件事，改完立刻 reload。这样出问题时你知道是刚才那次改动造成的。

用打包器的，先 `npm run build` 再 reload（或者跑 `--watch` 让它自动构建）。

## 第五步：调样式也在那里调

字号、间距、颜色 —— 在真实面板里改数字，看完再改。因为 `--color-text` 这类变量是
谁定义的、`--font-ui` 实际是什么字体、面板比你想的窄多少，都只有在那儿才能看见。

## 什么可以离开真实面板

**纯函数** —— 解析、格式化、状态转换 —— 直接 `node` 跑，比什么都快：

```bash
node -e 'import("./ui/parse.mjs").then(m => console.log(m.parse("# hi")))'
```

只有这种情况值得离开。样式、布局、交互、报错 —— 都在面板里看。

## 但「看」不等于「用鼠标点」

想看那个面板：`plugin_reload` 会把它切到前台，你不用自己找。

想验证交互：`workbenchBridge.invoke()` 能直接调命令、读 DOM、取状态 ——
比模拟鼠标可靠得多，也不受窗口坐标影响。

**别用 `osascript`、`cliclick`、Swift 的 `CoreGraphics` 去点界面上的元素。**

> 实测有一次，一个「随手画两笔」的插件需求花掉 37 次 bash 调用在模拟鼠标上，
> 只为了点开一个本来就自动打开的标签页。那 37 次里没有一次让插件变得更好。

### 想真的看见它：用 CDP

应用默认开着调试端口 `9333`，**不用做任何准备**。这个数字好记也好猜 ——
排除掉 9222（Chrome）和 9229（Node）之后，9333 是最容易被想到的那个。

技能自带一个脚本，不需要装任何东西（`fetch` / `WebSocket` / `Buffer` 都是 Node 自带，
不用 Playwright）：

```bash
S=<技能目录>/scripts/plugin-look.mjs

node $S --shot /tmp/panel.png                      # 截整个窗口
node $S --eval 'document.querySelector(".chat-aside")?.getBoundingClientRect().width'
node $S --click '[data-panel="my.panel"]' --wait 500 --shot after.png
```

`--click` 派发真实的 mousePressed/mouseReleased，不是 `element.click()` ——
canvas 和拖拽面只认指针序列。

### 什么时候用哪种

只有一种正确顺序，**没有「先在浏览器调界面再进面板验证」这一说**：

```
装进面板  →  看（截图 / 量尺寸 / 点一下）  →  改  →  再看
```

全程都在**同一个真实窗口**里。CDP 不是另一个调试环境，它只是让你**能看见**那个
面板的一双眼睛 —— 连的应用窗口和你用鼠标看的是同一个。

所以不要分两步走。**分两步的代价**：先在浏览器预览页调好，搬进插件之后容器宽度、
主题变量、相邻面板全都变了，你得再调一轮；而那一轮看到的才是真的。

### 什么情况才用浏览器

浏览器面板（`browser_*`）做的是另一件事：**看网页**。

- 你的插件要在里面打开一个外部页面 → 用 `browser_*` 验证那个页面
- 你的插件渲染了 iframe 或 `webview` → 那部分内容在 guest 里，`plugin-look` 截的是
  宿主窗口，两者各截各的

除此之外，调插件自己的界面，永远在插件面板里。

⚠️ **装上不等于画好了。** 面板 tab 在，但没被选中时内容区宽度是 0。截图前先
`--click '[data-panel="…"]'` 点开它，或者用 `plugin_reload` 让宿主替你切到前台。

端口相关：`WANDERPILOT_CDP_PORT=<n>` 换一个，`WANDERPILOT_CDP_PORT=0` 关掉。
只监听 `127.0.0.1`。

### 没开 CDP 的时候

那就只能确认**加载成功**（`plugin_reload` 的返回、`plugin_logs`）和**渲染了**
（没有红色虚线框），不能确认好不好看。

看不到的时候，做法是：**把可控的部分做对，然后说清楚你没验证什么。**

> 「布局用了 flex + 容器查询，窄到 200px 会先藏次要信息。**我没法看到实际渲染，
> 宽度和行高请你打开看一眼。**」

这比假装验证过更诚实，也更有用。

顺带一句为什么不去另建一个环境：mock 一套 api 的独立页面验证的是一个**不存在于宿主
的页面** —— 真实宽度、真实主题、真实相邻面板都没有，mock 还容易和真 api 不一致。
花二十分钟造它，看到的东西和打开那个面板完全不是一回事。

（`browser_screenshot` / `browser_eval` 操作的是**浏览器面板**，不是应用本身 ——
它们看见的是你在里面打开的网页，不是你的插件。）

## 交付：打成插件包

开发时用目录（`plugin_install` 直接指过去）。**交付时打成 `.zip`** —— 一个文件，
可以传、可以存、可以丢进对话里，对方 `plugin_install` 指一下就装上。

```bash
node <技能目录>/scripts/plugin-pack.mjs <插件目录>
# → <id>-<version>.zip，就在插件目录旁边
```

### 唯一的验收标准：别人的机器上装完就能跑

**不用装任何东西，不用 npm install，不用手动拷文件。** 双击安装，面板出来。

这条决定了包里放什么，也决定了不放什么。判断方法很朴素：**想象你把这台机器上的
`node_modules` 整个删掉，再把 `dist/` 里除了你打出来的那个文件之外的东西删掉 ——
插件还能起来吗？**

### 哪些依赖必须带

区分只有一种：**宿主会不会在运行时去找它。**

| 依赖 | 谁在用 | 怎么处理 |
| --- | --- | --- |
| `react`、`@xterm/xterm`、UI 库 | 你的 UI 源码 | Vite 已经打进 `dist/panel.mjs` 了，**不用带** |
| `ssh2`、`better-sqlite3` 这类 | `main.mjs` 里 `import` | **必须带**，宿主不会替插件装 |
| `vite`、`typescript`、`@types/*` | 只在你构建时用 | **绝不带**，它们是造 `dist/` 的工具 |

最容易错的是第二行。UI 依赖被 Vite 打包进去了，所以很多人会以为「依赖都已经在
产物里了」—— 然后忘记 `main.mjs` 的 `import` 是**运行时**解析的，那个文件一个字节
都没被打包。装到别人机器上第一条命令就 `ERR_MODULE_NOT_FOUND`。

反过来，把整个 `node_modules` 塞进去看着"安全"，实测是 34 MB 里 25 MB 是
TypeScript 和 Vite —— 一个跑起来的人永远不会加载它们。

### 打包脚本做的事

```bash
node plugin-pack.mjs <插件目录>
```

- 读 `main.mjs` 的 `import`，`node:` 内置和相对路径不算
- 没有运行时包 → `node_modules` 整个不进包
- 有 → **只带这些包和它们的传递依赖**，其余一律不带
- 排除 `src/`（除非 `--keep-src`）、`.git`、`preview`、`.workbench`、`.DS_Store`
- **核对清单里每个 `entry` 真的在包里** —— 忘了 build 的包能装上但面板挂不起来，
  那个错要到对方打开时才出现

实测一个真实的 SSH 插件：34 MB / 2853 文件 → **653 KB / 198 文件**，包里正好是
`ssh2` 加它的三个传递依赖。

### 装

`plugin_install("<path>/<id>-<version>.zip")`，跟给目录一样。

宿主接受两种 zip：`plugin.json` 在根目录，或者在唯一的一层顶目录里（Finder 右键
压缩文件夹默认是后者）。

### `README.md`

插件目录的一部分。装上之后别人手里只有一个 zip —— 没有目录可翻，没有源码可读，
README 是唯一能回答「这是什么、怎么用、它对我做了什么」的东西。

*内置插件可以没有。* 它们和应用同一个仓库、同一套 README 和 docs，没有「发给别人」
这一步。你写的插件是独立的一份，拿到它的人看不到那些。

写什么，按读者会问的顺序：

1. **一句话是什么** —— 「右侧面板里的秒表。开始 / 暂停 / 继续 / 计次 / 重置。」
2. **装完在哪** —— 哪个 slot，标签叫什么。用户装完找不到东西是最常见的问题。
3. **怎么用** —— 操作和它干什么，一个表就够。别写实现细节。
4. **它碰了什么** —— 读哪些文件、连什么网络、存到哪。一个插件如果有 `main.mjs`，
   用户有权知道它在后台做了什么。
5. **依赖** —— 用不用 `npm install`，要不要外部服务。

长度控制在半屏内。**README 是给人快速判断要不要用它，不是文档**；细节留在代码注释里。

打包时如果没有，`plugin-pack` 会列出这四节提醒一次，然后照常出包 —— 拦下来只会
让人绕过它，顺手补上才是目的。它会在 zip 里，所以以后插件市场可以直接展示这一份。

### 交付前自己验一次

在**全新的 profile** 里装这个 zip（不是你现在开发的那个），确认 `status: active`
和日志为空。开发目录能跑不代表包能跑 —— 两个环境差的就是依赖。

## 装到哪里

- 开发中：插件目录放哪都行，`plugin_install` 会记下路径
- **别放 `/tmp`** —— 系统会清理，插件链接就断了。要临时的话，做完挪到
  `~/Documents/<name>` 再重装
- 给别人用：整个目录打包，`plugin_install` 指向它

## 出错时

按症状查 → [debugging.md](debugging.md)