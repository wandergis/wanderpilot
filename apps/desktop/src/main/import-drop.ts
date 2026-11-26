/**
 * Reads provider config another agent dropped for us.
 *
 * The onboarding guide hands the person a prompt to paste into whatever agent they
 * already use; that agent writes `wanderpilot-import.json` into `<dataDir>/import/`.
 * This module picks it up on the next launch.
 *
 * It runs from the main process rather than from the providers plugin on purpose.
 * A plugin's `activate()` cannot see the host store of another plugin, and the
 * handoff happens once at startup — putting it in the plugin meant racing its own
 * activation, where a failure is silent (the file simply never moves).
 *
 * Four rules, each a decision:
 *
 * 1. **Never overwrite.** A provider that already exists is skipped, not replaced.
 *    The person configured that one by hand; an agent's guess about the same id
 *    must not silently change a working setup.
 * 2. **Validate with the same code the settings page uses.** `normalizeProvider`
 *    is the one gate, injected here as `normalize` so this module has no plugin
 *    import and can be tested alone.
 * 3. **Move, don't delete.** A processed file goes to `import/imported/` with a
 *    timestamp, so a person can see what was consumed.
 * 4. **Say what happened.** The result names every provider added, skipped or
 *    rejected, so "worked" and "quietly did nothing" look different.
 */
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, rename } from "node:fs/promises";
import { join } from "node:path";

/** The file the onboarding prompt tells another agent to write. */
export const IMPORT_FILENAME = "wanderpilot-import.json";

export interface ImportOutcome {
  changed: boolean;
  added: string[];
  skipped: string[];
  /** Human-readable reasons, one per rejected provider or file. */
  errors: string[];
  /** Files that were read, whether or not they produced anything. */
  files: string[];
}

export interface ImportOptions {
  dataDir: string;
  /** Provider ids already configured. */
  existing: readonly string[];
  normalize: (raw: unknown) => { errors?: string[]; provider?: { id: string } };
}

export interface ImportResult {
  outcome: ImportOutcome;
  /** Raw provider objects that passed validation, ready for the store. */
  providers: unknown[];
  /** The model the file asked for, if it named one that survived validation. */
  model?: { provider: string; id: string };
}

const emptyOutcome = (): ImportOutcome => ({
  changed: false,
  added: [],
  skipped: [],
  errors: [],
  files: [],
});

/**
 * Accepts both `{ providers: [...] }` and a bare array.
 *
 * The prompt shows the object form, but an agent that writes just the list has
 * still done the job — refusing it would be pedantry with a real cost.
 */
function providersOf(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  if (value && typeof value === "object" && Array.isArray((value as { providers?: unknown[] }).providers)) {
    return (value as { providers: unknown[] }).providers;
  }
  return [];
}

/** The model the file asks for, if it names one. */
function requestedModel(value: unknown): { provider: string; id: string } | undefined {
  if (!value || typeof value !== "object") return undefined;
  const model = (value as { model?: unknown }).model;
  if (!model || typeof model !== "object") return undefined;
  const { provider, id } = model as { provider?: unknown; id?: unknown };
  if (typeof provider !== "string" || typeof id !== "string") return undefined;
  return { provider: provider.trim(), id: id.trim() };
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Read every `*.json` in the drop folder and decide what to do with it.
 *
 * Writes nothing itself — the caller owns persistence.
 */
export async function readImport({
  dataDir,
  existing,
  normalize,
}: ImportOptions): Promise<ImportResult> {
  const importDir = join(dataDir, "import");
  const outcome = emptyOutcome();
  if (!existsSync(importDir)) return { outcome, providers: [] };

  let entries: string[];
  try {
    entries = await readdir(importDir);
  } catch (error) {
    outcome.errors.push(`cannot read ${importDir}: ${errorText(error)}`);
    return { outcome, providers: [] };
  }

  const seen = new Set(existing);
  const accepted: unknown[] = [];
  let model: { provider: string; id: string } | undefined;

  for (const name of entries.sort()) {
    if (!name.endsWith(".json")) continue;
    const path = join(importDir, name);
    outcome.files.push(name);

    let parsed: unknown;
    try {
      parsed = JSON.parse(await readFile(path, "utf8"));
    } catch (error) {
      outcome.errors.push(`${name}: not valid JSON — ${errorText(error)}`);
      continue;
    }

    const list = providersOf(parsed);
    if (list.length === 0) {
      outcome.errors.push(`${name}: no "providers" array`);
      continue;
    }

    for (const raw of list) {
      const result = normalize(raw);
      if (!result?.provider) {
        const detail = result?.errors?.length ? ` — ${result.errors.join("; ")}` : "";
        outcome.errors.push(`${name}: rejected a provider${detail}`);
        continue;
      }
      if (seen.has(result.provider.id)) {
        // Already configured, by hand or by an earlier import. Leave it alone.
        outcome.skipped.push(result.provider.id);
        continue;
      }
      seen.add(result.provider.id);
      accepted.push(raw);
      outcome.added.push(result.provider.id);
    }

    const wanted = requestedModel(parsed);
    if (wanted && !model) model = wanted;
  }

  outcome.changed = accepted.length > 0;
  return { outcome, providers: accepted, model };
}

/**
 * Move processed files aside once the caller has persisted what it needed.
 *
 * A file that failed to parse stays where it is: the same error shows up on the
 * next launch until the person fixes or removes it, which is the point — it is
 * still their file to fix.
 */
export async function archiveImports(dataDir: string, files: readonly string[]): Promise<void> {
  if (files.length === 0) return;
  const importDir = join(dataDir, "import");
  const target = join(importDir, "imported");
  await mkdir(target, { recursive: true });
  const stamp = new Date().toISOString().replaceAll(/[:.]/g, "-");
  for (const name of files) {
    const from = join(importDir, name);
    if (!existsSync(from)) continue;
    await rename(from, join(target, `${stamp}-${name}`)).catch(() => {});
  }
}