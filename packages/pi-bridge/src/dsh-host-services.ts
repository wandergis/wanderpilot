/**
 * The two smaller host services dsh plugins ask for: `settings` and `credentials`.
 *
 * `settings` — a plugin declares a namespace with a schema and stores values in
 * it. dsh hands it a schemastery Schema; the shape that matters is `register`
 * returning a store that can read, write and subscribe. We keep the values in
 * the workbench's own settings file under `dshPlugins.<namespace>`, so a plugin's
 * configuration survives a restart and shows up nowhere else.
 *
 * `credentials` — measured usage is `resolve(NAME)`, where NAME is an environment
 * variable name (`GITHUB_TOKEN`), returning `{ value }` or undefined. It is not a
 * general key store: nothing in the market sample reads provider API keys
 * through it. So this reads from `process.env` only, and deliberately cannot
 * reach the workbench's own secrets — a plugin getting its own token from the
 * environment is reasonable; a plugin reading the user's model API key is not.
 */

import type { EventEmitter } from "node:events";

/** What a settings store exposes to the plugin that registered it. */
export interface DshSettingsStore {
  /** Current values, or the schema defaults. */
  get: () => Record<string, unknown>;
  /** Replace one key. Returns the value that was stored. */
  set: (key: string, value: unknown) => unknown;
  /** Fires after any change. Returns an unsubscribe. */
  subscribe: (listener: () => void) => () => void;
}

export interface DshSettingsService {
  /** What a plugin calls: declare a namespace and get its store back. */
  register: (
    namespace: string,
    schema?: unknown,
    options?: { applies?: string },
  ) => DshSettingsStore;
  /** Everything stored, for the settings page. */
  snapshot: () => Record<string, Record<string, unknown>>;
}

/**
 * Reads defaults out of a schema without depending on schemastery's types.
 *
 * dsh plugins pass a schemastery Schema, which carries its defaults on
 * `toJSON()`. A plugin that passes something else gets no defaults, which is
 * degraded but not fatal — its `get()` still returns whatever was saved.
 */
function defaultsOf(schema: unknown): Record<string, unknown> {
  const candidate = schema as { toJSON?: () => unknown; dict?: unknown } | undefined;
  try {
    const json = candidate?.toJSON?.();
    if (json && typeof json === "object" && "dict" in json) {
      const dict = (json as { dict?: Record<string, unknown> }).dict;
      if (dict && typeof dict === "object") return { ...dict };
    }
  } catch {
    // A schema that throws here is one we cannot read defaults from; the store
    // still works with saved values only.
  }
  return {};
}

export function createDshSettingsService(input: {
  /** Read every namespace from wherever the host persists them. */
  read: () => Record<string, Record<string, unknown>>;
  /** Persist one namespace's values. */
  write: (namespace: string, values: Record<string, unknown>) => void;
}): DshSettingsService {
  const listeners = new Map<string, Set<() => void>>();
  const defaults = new Map<string, Record<string, unknown>>();

  const notify = (namespace: string) => {
    for (const listener of listeners.get(namespace) ?? []) listener();
  };

  const service: DshSettingsService = {
    register: (namespace, schema) => {
      if (schema !== undefined) defaults.set(namespace, defaultsOf(schema));

      // Values are read fresh on every `get` rather than cached: a plugin and the
      // settings page both write here, and a cached copy would show stale values
      // to whichever wrote second.
      const current = (): Record<string, unknown> => {
        // Object.assign rather than two spreads: a namespace that was never
        // saved is `undefined`, and spreading that throws. oxlint reads the
        // `?? {}` this needs as a useless fallback, so the copy is written out.
        const merged: Record<string, unknown> = {};
        Object.assign(merged, defaults.get(namespace));
        Object.assign(merged, input.read()[namespace]);
        return merged;
      };

      return {
        get: current,
        set: (key, value) => {
          const next = { ...current(), [key]: value };
          input.write(namespace, next);
          notify(namespace);
          return value;
        },
        subscribe: (listener) => {
          const set = listeners.get(namespace) ?? new Set();
          set.add(listener);
          listeners.set(namespace, set);
          return () => {
            set.delete(listener);
          };
        },
      };
    },
    snapshot: () => input.read(),
  };

  return service;
}

/** One resolved credential, in the shape dsh plugins read. */
export interface DshCredential {
  value: string;
  /** Where it came from, for diagnostics. */
  source: string;
}

export interface DshCredentialsService {
  /** `resolve("GITHUB_TOKEN")` -> `{ value }` or undefined. */
  resolve: (name: string) => Promise<DshCredential | undefined>;
  /** Named records are not supported; answering undefined is the honest reply. */
  readRecord: (key: string) => Promise<undefined>;
}

/**
 * Reads credentials from the environment.
 *
 * Deliberately narrow: `process.env` only. The workbench keeps model provider
 * keys in its own encrypted store, and a third-party plugin has no business
 * reading them — no plugin in the market sample even asks. A plugin that needs
 * its own token gets it from the environment like any other CLI tool.
 */
export function createDshCredentialsService(input: {
  env?: NodeJS.ProcessEnv;
} = {}): DshCredentialsService {
  const env = input.env ?? process.env;
  return {
    resolve: async (name) => {
      if (typeof name !== "string" || name.length === 0) return undefined;
      const value = env[name];
      if (typeof value !== "string" || value.length === 0) return undefined;
      return { value, source: "environment" };
    },
    readRecord: async () => undefined,
  };
}

/**
 * The `systemPrompt` service: a plugin appends a paragraph to the agent prompt.
 *
 * Pi already has an injection point (the short runtime section), so this is a
 * thin register/collect pair rather than a new mechanism.
 */
export interface DshSystemPromptService {
  register: (contribution: { id: string; text: () => string } | string) => () => void;
  /** Every registered contribution, in registration order. */
  collect: () => string[];
}

export function createDshSystemPromptService(): DshSystemPromptService {
  const entries = new Map<string, () => string>();
  let counter = 0;
  return {
    register: (contribution) => {
      const id =
        typeof contribution === "string"
          ? `contribution-${(counter += 1)}`
          : (contribution.id ?? `contribution-${(counter += 1)}`);
      const text =
        typeof contribution === "string" ? () => contribution : contribution.text;
      entries.set(id, text);
      return () => {
        entries.delete(id);
      };
    },
    collect: () => {
      const out: string[] = [];
      for (const text of entries.values()) {
        try {
          const body = text();
          if (typeof body === "string" && body.trim().length > 0) out.push(body.trim());
        } catch {
          // A contribution that throws is skipped, not fatal to the turn.
        }
      }
      return out;
    },
  };
}

/** Kept so a caller can type the emitter it passes without importing node:events. */
export type DshEventSource = EventEmitter;