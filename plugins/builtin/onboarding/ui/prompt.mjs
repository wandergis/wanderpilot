/**
 * The prompt the onboarding guide hands to another agent.
 *
 * A person setting this app up usually already runs a model somewhere — Claude
 * Code, Cursor, a local gateway, an OpenAI-compatible relay. Making them retype
 * that into our form is busywork: their agent can read the same files and write
 * the right thing here. So the guide offers a prompt they paste into that agent,
 * and this module builds it.
 *
 * Three things shape the text:
 *
 * 1. **It asks before it writes.** The agent on the other side does not know which
 *    config the person cares about (they may have three), and guessing produces a
 *    provider list nobody wants. The prompt makes the first step a question.
 * 2. **It names the real path.** `dataDir` comes from the running app, so the
 *    instruction is `/Users/x/Library/Application Support/WanderPilot/workbench`,
 *    not "find the app data directory".
 * 3. **It asks the agent to verify.** Writing the file is not the end; the prompt
 *    requires reading it back and reporting what was written, so the person never
 *    has to open the app to find out whether it worked.
 */

/**
 * @typedef {object} PromptContext
 * @property {"en" | "zh-CN"} lang  Locale of the person reading the guide.
 */

/**
 * Where the receiving agent should write the file.
 *
 * `~/.wanderpilot` is a symlink the app maintains into its real data directory, so
 * the instruction is the same on every machine and on every OS — no absolute
 * `/Users/<name>/...` that only holds for one person, and no "find the app data
 * directory" hand-wave the agent has to interpret.
 */
export const IMPORT_DIR = "~/.wanderpilot/workbench/import";

/**
 * Known sources to migrate from.
 *
 * Each entry is described by *where the config lives*, because that is what the
 * receiving agent needs to go look at. A source we cannot name a path for still
 * gets an option — the agent can search, and pretending the list is exhaustive
 * would be worse than admitting it is not.
 */
export const MIGRATION_SOURCES = [
  { id: "claude-code", en: "Claude Code", zh: "Claude Code" },
  { id: "cursor", en: "Cursor", zh: "Cursor" },
  { id: "opencode", en: "opencode", zh: "opencode" },
  { id: "codex", en: "OpenAI Codex CLI", zh: "OpenAI Codex CLI" },
  { id: "other", en: "Something else", zh: "其他" },
];



/** Where each source keeps its model provider configuration. */
const SOURCE_HINTS = {
  "claude-code": {
    en: "~/.claude/settings.json, and ANTHROPIC_* in the environment",
    zh: "~/.claude/settings.json，以及环境变量里的 ANTHROPIC_*",
  },
  cursor: {
    en: "~/.cursor/ settings, and the model list inside the app",
    zh: "~/.cursor/ 里的设置，以及应用里的模型列表",
  },
  opencode: {
    en: "~/.config/opencode/ (providers.json / auth.json)",
    zh: "~/.config/opencode/（providers.json / auth.json）",
  },
  codex: {
    en: "~/.codex/config.toml, and OPENAI_* in the environment",
    zh: "~/.codex/config.toml，以及环境变量里的 OPENAI_*",
  },
  other: {
    en: "wherever that tool keeps its provider config — search the home directory",
    zh: "那个工具自己存配置的地方 —— 在用户目录里找",
  },
};

/**
 * The file the agent should write.
 *
 * Deliberately a plain list of providers in the same shape the settings page
 * saves: the app can validate it, and a person who opens it can read it.
 */
const TARGET_FILE = "wanderpilot-import.json";

/** What the written file must look like. Kept next to the prompt so they agree. */
export function importTemplate() {
  return JSON.stringify(
    {
      providers: [
        {
          id: "example",
          name: "Example Provider",
          api: "openai-completions",
          baseUrl: "https://api.example.com/v1",
          apiKey: "<the key>",
          models: [{ id: "some-model", name: "Some Model" }],
        },
      ],
      model: { provider: "example", id: "some-model" },
    },
    null,
    2,
  );
}

/**
 * Build the prompt for one source.
 *
 * Written in the second person to the *receiving* agent, so it can be pasted
 * verbatim. It reads as a task with an explicit finish line: ask, write, verify,
 * report.
 */
export function buildMigrationPrompt(source, ctx) {
  const target = `${IMPORT_DIR}/${TARGET_FILE}`;
  const hint = SOURCE_HINTS[source][ctx.lang === "zh-CN" ? "zh" : "en"];
  const label = MIGRATION_SOURCES.find((entry) => entry.id === source);
  const from = label ? (ctx.lang === "zh-CN" ? label.zh : label.en) : source;

  if (ctx.lang === "zh-CN") {
    return `帮我把「${from}」里正在用的模型提供商配置迁移到 WanderPilot。

## 第一步：先问我，不要猜

我可能有不止一套配置。先告诉我你找到了哪些（提供商名字、base URL、有哪些模型），
然后问我：用哪一套作为 WanderPilot 的默认？把哪几个模型放进列表？

**在我回答之前不要写任何文件。**

## 第二步：写这个文件

    ${target}

格式（只写我能确认的字段，不确定的留空，不要编）：

\`\`\`json
${importTemplate()}
\`\`\`

要求：

- \`api\` 只能是 \`openai-completions\` / \`openai-responses\` / \`anthropic-messages\` / \`google-generative-ai\`
- \`id\` 用小写字母开头，只含小写字母、数字、点、横线、下划线
- \`apiKey\` 原样复制，不要截断，不要打码
- \`model\` 指向的 \`provider\` + \`id\` 必须真的在 \`providers\` 里存在
- 不要写注释、不要写说明文字，这个文件要能被机器直接解析

配置从哪找：${hint}

## 第三步：写完自己验一遍

写完读回来，确认：

1. 是合法 JSON
2. 每个 provider 都有 id / name / baseUrl / apiKey / models
3. \`model\` 指向的那个模型确实在上面列着
4. 报告给我：写入了几个提供商、每个有几个模型、默认模型是哪个

如果哪一步做不到，告诉我卡在哪，不要留一个半成品文件。`;
  }

  return `Migrate the model provider I'm already using in ${from} into WanderPilot.

## Step 1: Ask me first, don't guess

I probably have more than one config. Tell me what you found — provider names, base
URLs, which models each one serves — then ask me: which set should WanderPilot use by
default, and which models should go in the list?

**Do not write any file until I answer.**

## Step 2: Write this file

    ${target}

Shape (only the fields I can actually confirm; leave the rest out rather than
inventing values):

\`\`\`json
${importTemplate()}
\`\`\`

Rules:

- \`api\` must be one of \`openai-completions\`, \`openai-responses\`,
  \`anthropic-messages\`, \`google-generative-ai\`
- \`id\` starts with a lowercase letter and uses only lowercase letters, digits,
  dots, dashes and underscores
- \`apiKey\` verbatim — do not truncate it, do not mask it
- \`model\` must point at a \`provider\` + \`id\` that actually exists in \`providers\`
- No comments, no prose — this file is parsed, not read

Where to look: ${hint}

## Step 3: Verify what you wrote

Read the file back and confirm:

1. It is valid JSON
2. Every provider has id / name / baseUrl / apiKey / models
3. The model named in \`model\` really is listed above
4. Report back: how many providers were written, how many models each has, and
   which model is the default

If any step is not possible, tell me where you got stuck instead of leaving a
half-written file.`;
}