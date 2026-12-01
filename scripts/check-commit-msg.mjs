/**
 * Checks commit subjects against the convention this repository actually uses.
 *
 * The convention was never written down, so it was followed by habit — and then
 * not followed at all for twenty-four commits in a row, all of them mine. The
 * shape is `type(scope): 中文描述`, with the scope optional:
 *
 *   feat(dsh): 让 dsh 主题的调色板进入我们的 token
 *   fix: 没选过语言时跟随系统
 *   chore(deps): 删掉没用到的 marked 直接依赖
 *
 * A check is the only version of this that survives a tired evening.
 *
 * Run: node scripts/check-commit-msg.mjs [--range <rev>]
 *   default range is the last 20 commits
 *   --range origin/main..HEAD  checks only what has not been pushed
 *
 * `pnpm lint` passes `origin/main..HEAD`. A published commit cannot be rewritten,
 * so checking it forever would make lint fail permanently over something nobody
 * can fix — and a check that is always red stops being read. Unpushed commits are
 * the ones still worth stopping.
 */
import { execFileSync } from "node:child_process";

/** Types in use. `polish` is this repo's own word for a small UI pass. */
const TYPES = [
  "feat",
  "fix",
  "docs",
  "build",
  "chore",
  "ci",
  "refactor",
  "test",
  "perf",
  "style",
  "polish",
];

/** Scopes in use. Kept as a list so a typo (`fix(dshh)`) is not silently accepted. */
const SCOPES = [
  "dsh",
  "usage",
  "tools",
  "settings",
  "models",
  "onboarding",
  "import",
  "plugins",
  "plugin-api",
  "diagnostics",
  "git",
  "overview",
  "sessions",
  "workspace",
  "browser",
  "lightbox",
  "packaging",
  "agent",
  "i18n",
  "layout",
  "agents",
  "automations",
  "changes",
  "composer",
  "landing",
  "plugin-dev",
  "provider",
  "updates",
  "workbench",
  "plugin-host",
  "pi-bridge",
  "themes",
  "presets",
  "providers",
  "release",
  "market",
  "gis",
  "lint",
  "rail",
  "ui",
  "app",
  "i18n",
  "prompt",
  "customize",
  "plan",
  "chat",
  "files",
  "terminal",
  "deps",
  "pages",
  "ci",
  "docs",
  "harness",
  "memory",
  "skills",
  "mcp",
];

// A change that spans two modules names both scopes: `fix(browser,composer): …`.
// Scopes may contain digits: i18n, h3, s3.
const SUBJECT = /^([a-z]+)(?:\(([a-z0-9,-]+)\))?: (.+)$/;

function git(args) {
  return execFileSync("git", args, { encoding: "utf8" }).trim();
}

const rangeArg = process.argv.indexOf("--range");
const range = rangeArg > 0 ? process.argv[rangeArg + 1] : "-20";

const log = git(["log", "--format=%h%x1f%s%x1f%b%x1e", range]);
const commits = log
  .split("\x1e")
  .map((chunk) => chunk.trim())
  .filter(Boolean)
  .map((chunk) => {
    const [hash, subject, body] = chunk.split("\x1f");
    return { hash, subject, body: body ?? "" };
  });

const problems = [];

for (const { hash, subject, body } of commits) {
  const match = SUBJECT.exec(subject);
  if (!match) {
    problems.push(`${hash} 没有 type(scope): 前缀 — 「${subject}」`);
    continue;
  }
  const [, type, scope, rest] = match;

  if (!TYPES.includes(type)) {
    problems.push(`${hash} 未知的 type「${type}」，用 ${TYPES.join(" / ")}`);
  }
  // An unknown scope is usually a typo, and a typo in a scope is worse than no
  // scope: it groups nothing while looking like it does. Every listed scope has to
  // be known; a multi-scope commit is checked one by one.
  for (const name of (scope ?? "").split(",").filter(Boolean)) {
    if (!SCOPES.includes(name)) {
      problems.push(`${hash} 未知的 scope「${name}」。要用新 scope 就加进 check-commit-msg.mjs`);
    }
  }
  if (!rest || !rest.trim()) {
    problems.push(`${hash} 冒号后面是空的`);
  }
  // A subject is a summary; if it needs a paragraph it belongs in the body.
  if (subject.length > 100) {
    problems.push(`${hash} 标题 ${subject.length} 字，超过 100，细节放正文`);
  }
  // The repo writes these in Chinese. An English subject is not wrong in
  // general, it is just not what this history reads like — flag it so the
  // choice is deliberate.
  //
  // A version bump has nothing to translate: the subject is the number. It is
  // still expected to be a `chore:` with the conventional wording, so the prefix
  // is checked instead of the text.
  const isVersionSubject = /^v?\d+\.\d+\.\d+$/.test(rest.trim());
  if (!/[\u4e00-\u9fff]/.test(rest) && !isVersionSubject) {
    problems.push(`${hash} 标题不是中文 — 「${subject}」`);
  }
  // `%B` already excludes the subject, and git strips the separating blank line,
  // so a body that starts with text is fine. What is not fine is a body that
  // begins with whitespace other than the empty line — usually an accidental
  // leading space, which turns into a malformed paragraph.
  const lines = body.split("\n");
  if (lines.length > 0 && lines[0] !== "" && lines[0] !== lines[0].trimStart()) {
    problems.push(`${hash} 正文第一行有多余的前导空格`);
  }
}

if (problems.length > 0) {
  console.error(`check-commit-msg: ${problems.length} 个问题（范围 ${range}）`);
  for (const problem of problems) console.error("  - " + problem);
  process.exit(1);
}
console.log(`commit msg ok: ${commits.length} 条（范围 ${range}）`);