import { writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

/**
 * Generates the provider brand catalog from @lobehub/icons.
 *
 * The plugin main process cannot import React or the package barrel, so the
 * catalog is rendered once at build time into plain SVG data. The runtime only
 * needs the generated module; @lobehub/icons stays a build-time source of truth.
 */
const root = resolve(import.meta.dirname, "..");
const require = createRequire(join(root, "package.json"));
const iconsRoot = dirname(require.resolve("@lobehub/icons/package.json"));
const mappingsPath = join(iconsRoot, "es", "features", "providerConfig.mjs");
const mappings = await import(pathToFileURL(mappingsPath).href);

const EXTRA = [
  { folder: "Claude", id: "claude", aliases: ["claude", "sonnet", "opus", "haiku"] },
  { folder: "Gemini", id: "gemini", aliases: ["gemini", "bard", "vertex", "vertexai"] },
  { folder: "Kimi", id: "kimi", aliases: ["kimi", "k2"] },
  { folder: "Qwen", id: "qwen", aliases: ["qwen", "dashscope", "qwenlm"] },
  { folder: "Qoder", id: "qoder", aliases: ["qoder"] },
  { folder: "Pi", id: "pi", aliases: ["pi", "piworkbench", "workbench"] },
  { folder: "Codex", id: "codex", aliases: ["codex", "openaicodex"] },
];

const EXTRA_ALIASES = {
  openai: ["openai", "gpt", "openaiplatform"],
  anthropic: ["anthropic", "anthropicai"],
  google: ["google", "googleai", "googleapis"],
  deepseek: ["deepseek"],
  zhipu: ["zhipu", "zai", "glm", "chatglm", "bigmodel", "zhipuai"],
  qwen: ["qwen", "dashscope", "qwenlm"],
  moonshot: ["moonshot"],
  magpie: ["magpie"],
  grok: ["xai", "grok", "supergrok"],
  bytedance: ["bytedance", "doubao", "volcengine", "ark"],
  baidu: ["baidu", "wenxin", "qianfan", "ernie"],
  tencent: ["tencent", "hunyuan"],
  minimax: ["minimax", "abab"],
  mistral: ["mistral", "codestral", "mixtral"],
  stepfun: ["stepfun", "stepfunai"],
  yi: ["yi", "01ai", "lingyi"],
  internlm: ["internlm", "shanghaiai"],
  baichuan: ["baichuan"],
  openrouter: ["openrouter"],
  ollama: ["ollama"],
  lmstudio: ["lmstudio"],
  groq: ["groq"],
  together: ["together", "togetherai"],
  fireworks: ["fireworks", "fireworksai"],
  siliconcloud: ["siliconcloud", "siliconflow"],
  novita: ["novita"],
  nebius: ["nebius"],
  cerebras: ["cerebras"],
  sambanova: ["sambanova", "samba"],
  deepinfra: ["deepinfra"],
  perplexity: ["perplexity", "pplx"],
  cohere: ["cohere"],
  nvidia: ["nvidia", "nemotron"],
  ai21: ["ai21", "jamba"],
  huggingface: ["huggingface", "hf"],
  replicate: ["replicate"],
  baseten: ["baseten"],
  anyscale: ["anyscale"],
  hyperbolic: ["hyperbolic"],
  jina: ["jina"],
  voyage: ["voyage"],
  nousresearch: ["nousresearch", "nous", "hermes"],
  reka: ["reka"],
  xiaomimimo: ["xiaomi", "mimo", "xiaomimimo"],
  vertexai: ["vertexai", "vertex"],
  azureai: ["azureai", "azureopenai"],
  bedrock: ["bedrock", "awsbedrock"],
  githubcopilot: ["githubcopilot", "copilot"],
  opencode: ["opencode"],
};

const PINNED = [
  "openai",
  "anthropic",
  "claude",
  "google",
  "gemini",
  "deepseek",
  "zhipu",
  "qwen",
  "moonshot",
  "kimi",
  "grok",
  "mistral",
  "minimax",
  "openrouter",
  "ollama",
  "lmstudio",
  "magpie",
  "qoder",
  "pi",
];

const slug = (value) =>
  String(value ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "")
    .slice(0, 40);

const normalizeAlias = (value) => String(value ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "");

const decode = (value) =>
  value
    .replaceAll("&amp;", "&")
    .replaceAll("&quot;", '"')
    .replaceAll("&#x27;", "'")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">");

function render(icon, folder) {
  const markup = renderToStaticMarkup(React.createElement(icon, { size: 24 }));
  const open = markup.match(/^<svg[^>]*viewBox="([^"]+)"[^>]*>/);
  if (!open) throw new Error(`No viewBox for ${folder}`);
  const title = markup.match(/<title>(.*?)<\/title>/s)?.[1];
  const body = markup
    .replace(/^<svg[^>]*>/, "")
    .replace(/<\/svg>$/, "")
    .replace(/<title>.*?<\/title>/s, "")
    .trim();
  return { viewBox: open[1], body, label: decode(title ?? folder) };
}

const brands = new Map();
for (const { Icon, keywords } of mappings.providerMappings) {
  // The upstream Qwen row renders the AlibabaCloud co-brand Mono mark; the
  // dedicated Qwen icon below is the accurate provider glyph.
  if (keywords.length === 1 && keywords[0] === "qwen") continue;
  const rendered = render(Icon, keywords[0]);
  const id = slug(rendered.label) || slug(keywords[0]);
  const aliasSet = new Set([...(keywords ?? []), ...(EXTRA_ALIASES[id] ?? [])]);
  const existing = brands.get(id);
  if (existing) {
    for (const alias of aliasSet) existing.aliases.add(alias);
    continue;
  }
  brands.set(id, { id, label: rendered.label, viewBox: rendered.viewBox, body: rendered.body, aliases: aliasSet });
}

for (const extra of EXTRA) {
  const mod = await import(
    pathToFileURL(join(iconsRoot, "es", extra.folder, "components", "Mono.mjs")).href
  );
  const rendered = render(mod.default, extra.folder);
  const aliasSet = new Set([...(EXTRA_ALIASES[extra.id] ?? []), ...extra.aliases]);
  brands.set(extra.id, {
    id: extra.id,
    label: rendered.label,
    viewBox: rendered.viewBox,
    body: rendered.body,
    aliases: aliasSet,
  });
}

for (const brand of brands.values()) {
  brand.aliases = [...brand.aliases]
    .map(normalizeAlias)
    .filter((alias) => alias.length >= 2)
    .filter((alias, index, list) => list.indexOf(alias) === index);
}

const rank = (id) => {
  const index = PINNED.indexOf(id);
  return index === -1 ? PINNED.length : index;
};
const ordered = [...brands.values()].sort((left, right) => {
  const byRank = rank(left.id) - rank(right.id);
  return byRank === 0 ? left.label.localeCompare(right.label) : byRank;
});

const output = `// Generated by scripts/generate-provider-icons.mjs from @lobehub/icons.
// Do not edit by hand; run \`pnpm icons:providers\` after upgrading the package.
export const PROVIDER_BRANDS = ${JSON.stringify(ordered, null, 2)};
`;

const target = join(root, "packages", "plugin-api", "src", "provider-icons.generated.mjs");
await writeFile(target, output);
console.log(`generated ${ordered.length} provider brands · ${target}`);
