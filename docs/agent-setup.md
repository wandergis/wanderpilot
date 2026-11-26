# 让别的 Agent 帮你配置

引导窗里有一个「复制提示词让 Agent 配置」。它给出一段可以直接粘贴到别的 agent
（Claude Code、Cursor、opencode、Codex，或其它）的提示词，让对方把你正在用的
模型配置写进一个约定位置。下次启动，WanderPilot 自己读。

这份文档是那段提示词背后的契约：文件放哪、什么格式、怎么验证。

## 一次完整的流程

```
用户在引导窗里选来源 → 复制提示词 → 粘贴给 agent
                                        ↓
                           agent 问你用哪一套配置
                                        ↓
                       写 ~/.wanderpilot/workbench/import/*.json
                                        ↓
                          用户重开应用 → 自动导入 → 移到 imported/
```

## 投放目录

```
~/.wanderpilot/workbench/import/
```

`~/.wanderpilot` 是应用自己维护的软链，指向真实数据目录。用 `~` 而不是绝对路径，
是因为它在任何机器、任何系统上都是同一句话——不需要对方去猜应用数据目录在哪。

处理完的文件移到同目录下的 `imported/`，带 ISO 时间戳前缀。**不删除**：导入没按
预期生效时，用户还能看到 agent 到底写了什么。

## 文件格式

文件名任意，只要以 `.json` 结尾。目录里所有文件都会被读。

```json
{
  "providers": [
    {
      "id": "my-gateway",
      "name": "My Gateway",
      "api": "openai-completions",
      "baseUrl": "https://api.example.com/v1",
      "apiKey": "sk-...",
      "models": [{ "id": "some-model", "name": "Some Model" }]
    }
  ],
  "model": { "provider": "my-gateway", "id": "some-model" }
}
```

也接受裸数组（`[{...}]`）——agent 写成那样也算干完了，没理由拒绝。

### 字段

| 字段 | 必填 | 说明 |
|---|---|---|
| `providers[].id` | 是 | 小写字母开头，只含小写字母、数字、点、横线、下划线 |
| `providers[].name` | 是 | 显示名 |
| `providers[].api` | 是 | `openai-completions` / `openai-responses` / `anthropic-messages` / `google-generative-ai` |
| `providers[].baseUrl` | 是 | `http(s)://` 开头的完整地址 |
| `providers[].apiKey` | 是 | 原样，不截断不打码 |
| `providers[].models[]` | 是 | 每条至少要有 `id` |
| `model` | 否 | 默认模型。指向的 provider + id 必须真的在列表里 |

## 四条规则

**1. 不覆盖。** 已存在的 provider（按 `id`）会被跳过并报告，不会被替换。用户手配
的那一份比 agent 猜的更可信。

**2. 用同一个校验器。** 导入走 `normalizeProvider`——设置页面用的也是它。两个入口
因此不可能对同一个文件给出不同结论。

**3. 移动而不删除。** 见上。解析失败的文件**留在原地**，这样下次启动会再报一次，
直到用户修好或删掉——那仍然是他的文件。

**4. 说清楚发生了什么。** 结果里分别列出 added / skipped / rejected，错误进诊断面板。
「成功了」和「悄悄没做事」必须长得不一样。

## 验证

导入发生在 `host.initialize()` 之后、第一个引擎启动之前，所以新 provider 立刻可用，
不需要重启第二次。

检查方式：

```bash
# 配置有没有进去
cat ~/.wanderpilot/workbench/plugin-state.json | jq '.data["builtin.providers"].providers[].id'

# 文件有没有被消费
ls ~/.wanderpilot/workbench/import/ ~/.wanderpilot/workbench/import/imported/
```

界面上：设置 → 模型来源，列表里应该出现那些 provider，模型选择器里能选中它们的模型。

## 常见失败

| 现象 | 原因 |
|---|---|
| 文件还在 `import/`，什么都没发生 | JSON 不合法，或没有 `providers` 数组。诊断面板里有一条 warn |
| provider 出现了，但没有模型 | `models` 是空的，或者模型 id 被引擎判定为不可用 |
| 明明写了却显示"已存在" | 同一个 `id` 已经在 store 里了（可能是之前手动配的） |
| 默认模型没变 | `model` 指向的模型没通过校验，被跳过了 |

## 为什么放在主进程

早先试过让 providers 插件在 `activate()` 里读投放目录。不成立：插件看不到自己的
store 是否已经被别处写过，而 `activate()` 的失败是静默的——文件不移动、没有日志、
界面上什么都看不出来。主进程在 `host.initialize()` 之后、`bootEngine()` 之前做这件事，
顺序确定，写完之后再让插件 `providers.reload` 重读一次。

## 相关

- `apps/desktop/src/main/import-drop.ts` — 读取、校验、归档（纯逻辑，有单测）
- `apps/desktop/src/main/workbench.ts` → `applyProviderImport()`
- `plugins/builtin/onboarding/ui/prompt.mjs` — 生成提示词
- `docs/environment.md` — `WANDERPILOT_DATA_DIR` 决定这里的根目录