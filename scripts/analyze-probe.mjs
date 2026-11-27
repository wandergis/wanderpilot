#!/usr/bin/env node
/**
 * Reads probe transcripts written by probe-plugin-skill.mjs and reports the signals
 * that indicate a *skill* problem rather than a hard task.
 *
 * One run that struggled tells you nothing. The same shape of struggle in three of
 * five says the instructions are pushing in the wrong direction — which is the only
 * kind of problem worth fixing by editing the skill rather than the case.
 *
 *   node scripts/analyze-probe.mjs .workbench
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = process.argv[2] ?? ".workbench";
const rows = [];

for (const entry of readdirSync(root, { withFileTypes: true })) {
  if (!entry.isDirectory() || !entry.name.startsWith("probe-")) continue;
  const sessions = join(root, entry.name, "sessions");
  if (!existsSync(sessions)) continue;
  const file = readdirSync(sessions).find((f) => f.endsWith(".jsonl"));
  if (!file) continue;

  const calls = [];
  const thinking = [];
  for (const line of readFileSync(join(sessions, file), "utf8").split("\n")) {
    if (!line.startsWith("{")) continue;
    let d;
    try { d = JSON.parse(line); } catch { continue; }
    for (const part of d.message?.content ?? []) {
      if (part.type === "toolCall") {
        const a = part.arguments ?? {};
        calls.push({ name: part.name, arg: String(a.command ?? a.path ?? a.file_path ?? "") });
      } else if (part.type === "thinking") {
        thinking.push(part.thinking ?? "");
      }
    }
  }

  const all = thinking.join(" ");
  const refs = new Set();
  for (const c of calls) {
    const m = c.arg.match(/plugin-development\/(?:references\/)?([\w-]+\.md)/);
    if (m) refs.add(m[1]);
  }

  rows.push({
    id: entry.name.replace(/^probe-/, ""),
    calls: calls.length,
    refs: [...refs].sort(),
    // The signals worth watching. Each one is a behaviour the skill is supposed to
    // prevent, so a non-zero count means the wording is not landing.
    hostSource: calls.filter((c) => /apps\/desktop\/src|plugins\/builtin\/(?!plugin-dev)/.test(c.arg)).length,
    guiClick: calls.filter((c) => /osascript|cliclick|CoreGraphics|System Events/.test(c.name + c.arg)).length,
    installed: calls.filter((c) => c.name === "plugin_install").length,
    reloaded: calls.filter((c) => c.name === "plugin_reload").length,
    checked: calls.filter((c) => /plugin-check\.mjs/.test(c.arg)).length,
    framework: /react|vue|svelte|solid/i.test(all),
  });
}

if (rows.length === 0) {
  console.log("no probes found under", root);
  process.exit(0);
}

rows.sort((a, b) => a.id.localeCompare(b.id));
const pad = (s, n) => String(s).padEnd(n);
console.log(pad("case", 16) + pad("calls", 7) + pad("inst", 6) + pad("rel", 5) +
  pad("check", 7) + pad("host", 6) + pad("gui", 5) + pad("fw", 4) + "refs");
for (const r of rows) {
  console.log(pad(r.id, 16) + pad(r.calls, 7) + pad(r.installed, 6) + pad(r.reloaded, 5) +
    pad(r.checked, 7) + pad(r.hostSource, 6) + pad(r.guiClick, 5) +
    pad(r.framework ? "yes" : "-", 4) + r.refs.join(","));
}

const count = (f) => rows.filter(f).length;
console.log();
console.log(`never installed      ${count((r) => r.installed === 0)} / ${rows.length}`);
console.log(`never ran the check  ${count((r) => r.checked === 0)} / ${rows.length}`);
console.log(`read host source     ${count((r) => r.hostSource > 0)} / ${rows.length}`);
console.log(`drove the GUI        ${count((r) => r.guiClick > 0)} / ${rows.length}`);
