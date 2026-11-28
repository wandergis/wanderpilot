#!/usr/bin/env node
/**
 * Checks that every pin of a shared dependency names the same version.
 *
 * Why this exists: a Pi upgrade left the status bar reporting the old version
 * while `node_modules` was already new. The cause was two pins of the same
 * package — `apps/desktop` and `packages/pi-bridge` both list
 * `@earendil-works/pi-coding-agent`, and only one had been bumped. pnpm then
 * installed a second copy under `apps/desktop/node_modules`, and that is what
 * the main process resolved at runtime.
 *
 * Nothing failed. Typecheck only complained about a duplicate type, which reads
 * like a TS quirk rather than "you have two versions installed".
 *
 * Run with no arguments to print a table; `--json` for machine output.
 */
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");

/** Workspace manifests that can pin a dependency. */
const MANIFESTS = [
  "package.json",
  "apps/desktop/package.json",
  "packages/pi-bridge/package.json",
  "packages/plugin-host/package.json",
  "packages/plugin-api/package.json",
];

/**
 * Packages that must move together.
 *
 * The Pi SDK is one runtime split across packages: `pi-ai` supplies the model
 * client and `pi-coding-agent` the agent loop, and they share internal types.
 * Mixing 1.6 and 1.7 type-checks into a private-property mismatch at best.
 */
const MUST_MATCH = [/^@earendil-works\//, /^pi-/, /^@juicesharp\//, /^@aliou\//, /^@tintinweb\//, /^@ff-labs\//];

function readManifest(rel) {
  try {
    const raw = readFileSync(join(root, rel), "utf-8");
    const parsed = JSON.parse(raw);
    // Spreading undefined adds nothing, so no `?? {}` is needed here.
    return {
      ...parsed.dependencies,
      ...parsed.devDependencies,
    };
  } catch {
    return null;
  }
}

/** A range spec like `^1.7.0` still has to agree on its floor. */
function normalize(spec) {
  return spec.replace(/^[\^~]/, "");
}

export function collectPins(manifests = MANIFESTS, reader = readManifest) {
  /** @type {Map<string, Array<{file: string, spec: string}>>} */
  const pins = new Map();
  for (const file of manifests) {
    const deps = reader(file);
    if (!deps) continue;
    for (const [name, spec] of Object.entries(deps)) {
      if (!MUST_MATCH.some((re) => re.test(name))) continue;
      if (!pins.has(name)) pins.set(name, []);
      pins.get(name).push({ file, spec });
    }
  }
  return pins;
}

/** Every disagreement, as {name, versions, locations}. */
export function findDrift(pins) {
  const drift = [];
  for (const [name, entries] of pins) {
    const distinct = [...new Set(entries.map((e) => normalize(e.spec)))];
    if (distinct.length > 1) {
      drift.push({
        name,
        versions: distinct,
        locations: entries.map((e) => `${e.file}: ${e.spec}`),
      });
    }
  }
  return drift;
}

if (import.meta.filename === process.argv[1]) {
  const pins = collectPins();
  const drift = findDrift(pins);

  if (process.argv.includes("--json")) {
    console.log(JSON.stringify({ pins: Object.fromEntries(pins), drift }, null, 2));
  } else {
    const rows = [...pins].flatMap(([name, entries]) =>
      entries.map((e) => ({ name, file: e.file, spec: e.spec })),
    );
    const nameWidth = Math.max(...rows.map((r) => r.name.length), 4);
    for (const row of rows) {
      console.log(`${row.name.padEnd(nameWidth)}  ${row.spec.padEnd(10)}  ${row.file}`);
    }

    if (drift.length === 0) {
      console.log(`\nversion-pins ok: ${pins.size} 个包，pin 一致`);
    } else {
      console.error("\n共享依赖的版本不一致：");
      for (const item of drift) {
        console.error(`  ${item.name}  ${item.versions.join(" vs ")}`);
        for (const where of item.locations) console.error(`    ${where}`);
      }
      console.error(
        "\n只改一处会让 pnpm 装出第二份副本，运行时解析到的可能是旧的那个。" +
          "\n症状是版本号报旧值而 node_modules 里是新值 —— 先怀疑这里。",
      );
      process.exitCode = 1;
    }
  }
}