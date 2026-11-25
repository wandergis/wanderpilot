# PDF 与 Office 文件的处理方案

调研结论 + 建议路线。**目前未实施**，先把测过的数据和判断记下来，免得下次重新查一遍。

---

## 零、先说结论

| 目标 | 现状 | 建议 |
|---|---|---|
| PDF 让模型能读 | ❌ 完全进不来 | ✅ 可行，纯 Electron，零依赖 |
| Office 让模型能读 | ❌ 完全进不来 | ⚠️ 只能抽文本，排版的丢了 |
| Office 渲染成图 | ❌ | ❌ 不建议做（见第四节） |

**PDF 便宜、值得做；Office 贵且效果有限，先不做。**

---

## 一、现在的入口状态

比"没有解析"更早一步：**这些文件根本进不来。**

`apps/desktop/src/renderer/components/Composer.tsx`：

```ts
const MAX_FILE_BYTES = 256 * 1024;   // 256 KB
function isTextFile(file: File) {
  return TEXT_EXTENSIONS.has(fileExtension(file.name));  // 只认源码后缀
}
```

文本附件走 `file.text()` 读成字符串，上限 256 KB，后缀白名单是源码类型。
PDF / docx / xlsx 既不在白名单里，也超了体积上限。

所以做这件事的第一步不是"解析"，是**放开入口并分流**：真正的文本走原路，
二进制文档走新的解析管线。

---

## 二、模型侧能接收什么（这决定了整个方案）

`@earendil-works/pi-ai` 的 `types.d.ts`：

```ts
// 用户消息的内容块
content: string | (TextContent | ImageContent)[]

interface TextContent  { type: "text";  text: string }
interface ImageContent { type: "image"; data: string; mimeType: string }
```

**没有 `DocumentContent`。** 只有文本和图片两种。

### 两个 provider 路径对同一个 `mimeType` 的反应完全不同

```js
// anthropic-messages.js
convertImageBlock(image) => ({
  type: "image",
  source: { type: "base64", media_type: image.mimeType, data: image.data },
})

// openai-completions.js
{ type: "image_url", image_url: { url: "data:<mimeType>;base64,<data>" } }
```

- **Anthropic**：`media_type` 原样透传 → 塞 `application/pdf` 是**原生支持的 PDF 理解**，
  模型直接读文字层和版面，不经过任何渲染。
- **OpenAI 兼容**：拼成一个 `image_url` 的 data URL → 网关看到 PDF 会直接报错。

**我们的默认 api 是 `openai-completions`**（`engine.ts:2251`），所以这条原生路径现在走不通。
这既是限制，也是将来的一个优化点：用户配了 Anthropic 时可以走原生、质量更好。

---

## 三、PDF：渲染成图是可行的，且零依赖

### 实测

在真实 Electron 里用一个 300×400 的单页 PDF（带文字层）验证：

```js
const win = new BrowserWindow({ show: false, width: 1000, height: 1200 });
await win.loadURL("data:application/pdf;base64," + base64);
await new Promise(r => setTimeout(r, 2500));
const img = await win.capturePage();
```

结果：

```
ok: true, bytes: 16627, size: 2000×1998
```

**Chromium 自带 PDF 插件，`loadURL` + `capturePage` 就能出图。**

不需要：

- ❌ pdf.js（多一层 bundle，自己还要处理 worker/canvas）
- ❌ poppler / `pdftotext` / `pdftoppm`（本机 `which` 全都没有，打包还要带 20–40 MB）
- ❌ mutool / qpdf（同上）

这一点很关键：**PDF 是唯一一个不需要引入任何东西就能做好的格式。**

### 关于"判断是扫描件还是可识别文件"

这个判断很便宜，但**结论是两种走同一条路**：

> 都渲染成图；"有没有文字层"只用来决定要不要**额外**附一段文本。

理由：

| | 扫描件 | 有文字层 |
|---|---|---|
| 渲染成图 | ✅ 视觉模型能读 | ✅ 也能读，但丢了可搜索文本 |
| 提取文字 | ❌ 提不出来 | ✅ 白拿一份结构化文本 |

判断的价值是后者"锦上添花"，不是分叉。而判断本身在 Chromium 里可以靠
`webContents.executeJavaScript` 读 PDF 插件的内部状态，或者干脆不做判断、
直接只给图片——**扫描件和有文字层的 PDF，图都是够用的**。

### 成本要控制的地方

一张 @2x 的 A4 页 ≈ 2000×2800 → 按现有 `image-rules.ts` 缩到长边 2048。
**每页一张图就是一份图 token**，20 页就是 20 份。这是主要的成本来源，不是 CPU。

所以必须设页数上限（比如 20），超了明确提示，而不是静默截断。

### 建议的管线

```
Composer 收 .pdf
  → 主进程：隐藏 BrowserWindow loadURL(data:application/pdf)
  → 逐页 capturePage（或用 Chromium 的打印分页）
  → 每页过 image-transform.transformImage()（已有的 photon 链路）
  → 作为多张 ImageContent 塞进同一条消息
```

复用已有的 `image-worker` / `transformImage`，不需要新的图像管线。

### 待解决的细节（实施时才需要）

- **逐页渲染**：`capturePage` 一次拿整个可视区。要分页得靠窗口高度 + 滚动，
  或者用 `webContents.printToPDF` 再解析——后者又绕回来了。这块要实测。
- **页数探测**：先要知道总页数才能决定截几张。PDF 插件内部有 API，但不在
  Electron 文档里，可能得读 `/Type /Page` 的出现次数（粗糙但够用）。

---

## 四、Office：没有便宜又好的方案

### 三个选项的真实代价

| 方案 | 支持度 | 代价 |
|---|---|---|
| **内置 LibreOffice** | docx/xlsx/pptx 全能转 PDF 或图片 | **~700 MB**，签名、公证、启动 3–8 秒 |
| **纯 JS 解析** | docx/xlsx 可行；**pptx 很难** | 解析成文本可以，**渲染成图做不到** |
| **系统 `qlmanage`** | 看用户装没装 Office/Pages | 不可靠，不能作为产品依赖 |

「Office COI」应该指的是 LibreOffice（`soffice --convert-to`）这类转换服务。
它是唯一能把 Office **渲染成图片**的现成方案，但 700 MB 的包体和启动时间
对一个桌面工作台来说不成比例。

### 纯 JS 这条路的实际能力

好消息：`.docx` / `.xlsx` / `.pptx` 本质都是 **zip + XML**，而 Node 内置 `zlib`
就能解包（`node:zlib`，已验证可用）。所以：

- ✅ 抽文字、段落顺序、表格单元格、sheet 名 → 可行
- ✅ 抽 pptx 每页的文本 → 可行
- ❌ 公式计算结果（xlsx 只存公式字符串，要自己求值）
- ❌ 图表、图片、SmartArt、排版 → 全丢
- ❌ 渲染成图 → 做不到

**结论：Office 只能做到"让模型知道文档说了什么"，做不到"让模型看到文档长什么样"。**

### 建议

**先不做。** 检测到 Office 文件时给一句提示：
「复杂排版建议另存为 PDF」，而不是给一个会丢一半信息的半成品。

如果将来确实要做，做**第二层**（抽文本、不渲染），并且明确告诉用户
"图表和排版不会包含在内"。

---

## 五、如果要做，建议的顺序

分三层，每层独立可用，不追求一次做完。

### 第一层：PDF（性价比最高，建议先做）

- 纯 Electron，零新依赖
- 视觉模型直接看图，**扫描件也能读**（这是相对纯文本提取的最大优势）
- 复用现有 `image-transform` / `image-worker`
- 需要新增：页数上限、逐页渲染、每页的图 token 预算

### 第二层：Office 抽文本

- 基于 `node:zlib` 手写 zip 解包，或引一个小的 zip 库
- 只给文本，明确告知丢什么
- 成本主要是 XML 解析的边界情况（合并单元格、嵌套表格、脚注）

### 第三层：Office 渲染成图（**不建议做**）

- 只有 LibreOffice 一条路
- 700 MB 包体 + 启动时间
- 除非将来有"必须看原始排版"的硬需求，否则不值

---

## 六、还有个更省事的备选

如果只是想让模型"读到"一份文档，而不是"看到"它：

**让模型自己用工具读。** 我们已经有终端、有文件系统访问。
用户把 PDF 放进工作区，模型用命令行工具处理（`pdftotext` 用户可以自己装）。
这样：

- ✅ 零开发成本
- ✅ 用户自己控制装什么
- ❌ 需要用户装外部工具
- ❌ 不能直接粘贴，得先存成文件

**这条路的适用场景和有内置解析完全不同**：前者适合"我有一堆文档在工作区里"，
后者适合"我刚复制了一份 PDF 想马上问它"。两者不冲突。

---

## 附：验证过的命令和数据

```bash
# 本机没有 PDF 工具链（打包也不能依赖）
which pdftotext pdftoppm mutool qpdf   # 全都没有
which sips textutil qlmanage           # 系统自带，但不解析 PDF 文本

# pi 及其子包没有任何文档解析依赖
node -e "const p=require('./node_modules/@earendil-works/pi-coding-agent/package.json');
         console.log(Object.keys(p.dependencies).filter(d=>/pdf|office|docx|xlsx/i.test(d)))"
# → []

# Electron 渲染 PDF：见第三节实测
```

相关文件：

- `apps/desktop/src/renderer/components/Composer.tsx` — 入口，`MAX_FILE_BYTES` / `isTextFile`
- `apps/desktop/src/renderer/image-intake.ts` — 图片入口，PDF 的图要复用这条
- `apps/desktop/src/main/image-transform.ts` — photon 编码
- `apps/desktop/src/main/image-worker.ts` — worker 线程
- `packages/plugin-api/src/image-rules.ts` — 共享的尺寸/类型规则
- `node_modules/@earendil-works/pi-ai/dist/types.d.ts:259-282` — 内容块定义