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

默认启动的应用**没有**开调试端口。但设一个环境变量就有：

```bash
WANDERPILOT_CDP_PORT=9333 open -a WanderPilot
# 或者用 electron 直接起
WANDERPILOT_CDP_PORT=9333 <app>/Contents/MacOS/WanderPilot
```

**不需要装任何东西。** `fetch`、`WebSocket`、`Buffer` 都是 Node 自带 —— 不用
Playwright，不用 puppeteer，不要 `npm install`。

```js
// 保存成 shot.mjs，然后 `node shot.mjs`
const targets = await (await fetch("http://127.0.0.1:9333/json/list")).json();
const page = targets.find((t) => t.type === "page");
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener("open", r, { once: true }));

let id = 0;
const send = (method, params = {}) =>
  new Promise((resolve) => {
    const mid = ++id;
    const onMsg = (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id === mid) { ws.removeEventListener("message", onMsg); resolve(m.result); }
    };
    ws.addEventListener("message", onMsg);
    ws.send(JSON.stringify({ id: mid, method, params }));
  });

const shot = await send("Page.captureScreenshot", { format: "png" });
writeFileSync("shot.png", Buffer.from(shot.data, "base64"));
ws.close();
```

同一个连接还能：

- `Runtime.evaluate` 读 DOM、量尺寸、派发 PointerEvent、调 `workbenchBridge.invoke()`
- `Input.dispatchMouseEvent` 真的点一下

实测过整条链路（用 `/Applications/WanderPilot.app` 这个**已安装版本**，不是仓库里的开发版）：
设端口起应用 → `/json/list` 拿到 page target → `Page.captureScreenshot` 拿到 926 KB 的 PNG
→ 图里是正在使用的会话，22 个已装插件的 DOM 都在。

⚠️ 装上不等于画好了 —— 面板 tab 在，但**内容区宽度是 0**，因为那个 tab 没被选中。
截图前先点开它，或者直接用 `plugin_reload` 让宿主替你切到前台。

**这是唯一能真看到插件的方式**，因为它连的就是应用自己的窗口 —— 真实宽度、真实主题、
真实相邻面板。比 mock 一套 api 的独立页面强得多。

⚠️ 它需要重启应用才能生效（环境变量在启动时读）。开发途中改一次就够，之后一直有效。

### 没开 CDP 的时候

那就只能确认**加载成功**（`plugin_reload` 的返回、`plugin_logs`）和**渲染了**
（没有红色虚线框），不能确认好不好看。

**不要为此搭一套 mock api 的测试台。** 那验证的是一个不存在于宿主的页面：真实宽度、
真实主题、真实相邻面板都没有，mock 还容易和真 api 不一致。

看不到的时候，做法是：**把可控的部分做对，然后说清楚你没验证什么。**

> 「布局用了 flex + 容器查询，窄到 200px 会先藏次要信息。**我没法看到实际渲染，
> 宽度和行高请你打开看一眼。**」

这比假装验证过、或者花二十分钟造一个假的验证环境，都更诚实也更有用。

（`browser_screenshot` / `browser_eval` 操作的是**浏览器面板**，不是应用本身 ——
它们看见的是你在里面打开的网页，不是你的插件。）

## 装到哪里

- 开发中：插件目录放哪都行，`plugin_install` 会记下路径
- **别放 `/tmp`** —— 系统会清理，插件链接就断了。要临时的话，做完挪到
  `~/Documents/<name>` 再重装
- 给别人用：整个目录打包，`plugin_install` 指向它

## 出错时

按症状查 → [debugging.md](debugging.md)