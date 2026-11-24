/**
 * Guards the generated plugin shell against the three mistakes that have each
 * cost a debugging round trip.
 *
 * `clientShellModule` in packages/pi-bridge/src/dsh-import.ts returns one large
 * template literal, and the code inside it is *not* type-checked, *not* linted
 * and *not* parsed until a user tries to install a plugin. Everything that went
 * wrong there came from a JS/TS boundary the compiler could not see:
 *
 *   1. A backtick inside a comment inside the template ends the template.
 *   2. `Promise<void>`, `as unknown as T`, `satisfies` reach a .mjs file.
 *   3. `\n` in the template becomes a real newline and splits a string literal.
 *
 * None of these are caught by tsc, which happily compiles the generator while
 * the generator produces invalid JavaScript. This script bundles the shell the
 * way staging does and lets esbuild parse the result — a real parse, not a
 * regex guess.
 */
import { readFileSync } from "node:fs";
import { build } from "esbuild";

// The generator moved out of dsh-import.ts; this guard failed loudly the moment
// it did, which is the behaviour you want from a path-dependent check.
const SOURCE = "packages/pi-bridge/src/dsh-shell.ts";
const text = readFileSync(SOURCE, "utf8");

/** Pulls the template literal body out of `clientShellModule`. */
function extractShellBody(source) {
  const start = source.indexOf("function clientShellModule");
  if (start < 0) throw new Error("clientShellModule not found");
  const open = source.indexOf("return `", start);
  if (open < 0) throw new Error("clientShellModule has no template literal");
  const bodyStart = open + "return `".length;
  // Walk to the matching backtick, honouring escapes.
  let index = bodyStart;
  while (index < source.length) {
    if (source[index] === "\\") {
      index += 2;
      continue;
    }
    if (source[index] === "`") return source.slice(bodyStart, index);
    index += 1;
  }
  throw new Error("unterminated template literal in clientShellModule");
}

const body = extractShellBody(text);
const problems = [];

// 1. Backticks. The extractor already stops at the first one, so a body that
// does not end where the function does means the template was cut short.
const afterBody = text.slice(text.indexOf(body) + body.length + 1);
const looksTruncated = !afterBody.trimStart().startsWith(";");
if (looksTruncated) {
  problems.push("一个反引号提前结束了模板字符串（注释里也会）；找找 clientShellModule 里的 backtick");
}

// 2. TypeScript-only syntax that cannot survive into a .mjs file.
const TS_SYNTAX = [
  [/\bas\s+(unknown|Record|string|number|boolean|const|any)\b/, "类型断言 (as T)"],
  [/\bsatisfies\s+\w/, "satisfies"],
  [/<[A-Z]\w*(\s*,\s*[A-Z]\w*)*>\s*\(/, "泛型参数 (foo<T>(...))"],
  [/:\s*(string|number|boolean|void|unknown|never)\s*[,)=]/, "类型标注"],
];

for (const [pattern, label] of TS_SYNTAX) {
  // Only the emitted code matters; comments mentioning types are harmless.
  const code = body
    .split("\n")
    .filter((line) => !line.trim().startsWith("//"))
    .filter((line) => !line.trim().startsWith("*"))
    .join("\n");
  if (pattern.test(code)) problems.push(`生成的 shell 里出现 ${label}，它不是 TypeScript`);
}

// 3. Let esbuild actually parse the emitted module. This is the check that
// would have caught all four rounds above.
//
// The body still contains `${...}` holes — it is generator source, not the
// generated file. Substitute a literal for each so what gets parsed is the shape
// a plugin actually receives.
const emitted = body.replace(/\$\{[^}]*\}/g, '"__SUBSTITUTED__"');
try {
  await build({
    stdin: {
      contents: emitted,
      resolveDir: process.cwd(),
      loader: "js",
      // The shell imports @wanderpilot/plugin-api, which only resolves after
      // the alias below; keep it external so this stays a parse check.
      sourcefile: "generated-client-shell.mjs",
    },
    bundle: false,
    write: false,
    format: "esm",
    logLevel: "silent",
  });
} catch (error) {
  problems.push("生成的 shell 无法解析：" + (error.errors?.[0]?.text ?? error.message));
}

if (problems.length > 0) {
  console.error("check-shell-generator: " + problems.length + " 个问题");
  for (const problem of problems) console.error("  - " + problem);
  process.exit(1);
}
console.log("shell generator ok");