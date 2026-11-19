import { existsSync, readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import type {
  ProviderImportCandidate,
  ProviderImportModel,
  ProviderImportScan,
  ProviderImportSource,
  ProviderImportSourceInfo,
} from "@pi-workbench/plugin-api";

const PROTOCOLS = new Set([
  "openai-completions",
  "openai-responses",
  "anthropic-messages",
  "google-generative-ai",
]);
const ID_PATTERN = /^[a-z][a-z0-9._-]{0,63}$/;

const asString = (value: unknown): string =>
  typeof value === "string" ? value.trim() : "";
const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);
const positiveInt = (value: unknown): number | undefined => {
  const number = typeof value === "number" ? value : Number.parseInt(String(value ?? ""), 10);
  return Number.isFinite(number) && number > 0 ? Math.round(number) : undefined;
};

/** Provider ids become model prefixes, so they have to satisfy the store rule. */
function normalizeId(raw: string): string {
  const cleaned = raw
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^[^a-z]+/, "")
    .replace(/-{2,}/g, "-")
    .replace(/^[-._]+|[-._]+$/g, "")
    .slice(0, 64);
  return ID_PATTERN.test(cleaned) ? cleaned : "";
}

function normalizeProtocol(raw: string, baseUrl: string): string {
  const value = raw.toLowerCase();
  if (PROTOCOLS.has(value)) return value;
  if (value.includes("anthropic")) return "anthropic-messages";
  if (value.includes("responses")) return "openai-responses";
  if (value.includes("google") || value.includes("gemini")) return "google-generative-ai";
  if (baseUrl.includes("anthropic")) return "anthropic-messages";
  return "openai-completions";
}

/**
 * opencode supports `{env:NAME}` and `{file:path}` placeholders. Pi configs use
 * the env form. Values are resolved without ever echoing secrets.
 */
function substitute(value: string, env: NodeJS.ProcessEnv, baseDir: string, home: string): string {
  const withEnv = value.replace(
    /\{env:([A-Za-z_][A-Za-z0-9_]*)\}/g,
    (_match, name: string) => asString(env[name]),
  );
  return withEnv.replace(/\{file:([^}]+)\}/g, (_match, rawPath: string) => {
    const path = rawPath.trim();
    const target = path.startsWith("~/")
      ? join(home, path.slice(2))
      : path.startsWith("/")
        ? path
        : resolve(baseDir, path);
    try {
      return readFileSync(target, "utf8").trim();
    } catch {
      return "";
    }
  });
}

/**
 * JSONC is JSON plus comments and trailing commas. A small scanner keeps the
 * import reader independent from a formatter dependency.
 */
export function parseJsonc(text: string): unknown {
  let out = "";
  let inString = false;
  let escaped = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    const next = text[index + 1];
    if (inString) {
      out += char;
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') {
      inString = true;
      out += char;
      continue;
    }
    if (char === "/" && next === "/") {
      while (index < text.length && text[index] !== "\n") index += 1;
      out += "\n";
      continue;
    }
    if (char === "/" && next === "*") {
      index += 2;
      while (index < text.length && !(text[index] === "*" && text[index + 1] === "/")) index += 1;
      index += 1;
      continue;
    }
    out += char;
  }
  return JSON.parse(out.replace(/,\s*([}\]])/g, "$1"));
}

async function readJsoncFile(path: string, errors: string[]): Promise<unknown | undefined> {
  if (!existsSync(path)) return undefined;
  try {
    return parseJsonc(await readFile(path, "utf8"));
  } catch (error) {
    errors.push(`${path}: ${error instanceof Error ? error.message : String(error)}`);
    return undefined;
  }
}

function piModels(raw: unknown): ProviderImportModel[] {
  const list = Array.isArray(raw)
    ? raw
    : isRecord(raw)
      ? Object.entries(raw).map(([id, entry]) =>
          isRecord(entry) ? { id, ...entry } : { id },
        )
      : [];
  const models: ProviderImportModel[] = [];
  for (const entry of list) {
    if (!isRecord(entry)) continue;
    const id = asString(entry.id);
    if (!id) continue;
    models.push({
      id,
      name: asString(entry.name) || undefined,
      reasoning: entry.reasoning === true ? true : undefined,
      input: Array.isArray(entry.input)
        ? entry.input.filter((item): item is string => typeof item === "string")
        : undefined,
      contextWindow: positiveInt(entry.contextWindow),
      maxTokens: positiveInt(entry.maxTokens),
    });
  }
  return models;
}

/**
 * opencode model entries use the map key as the selectable id and `modelID`
 * as the wire id, plus `limit.context` / `limit.output`, `capabilities.input`
 * and `disabled`.
 */
function opencodeModels(raw: unknown): ProviderImportModel[] {
  if (!isRecord(raw)) return [];
  const models: ProviderImportModel[] = [];
  for (const [key, entry] of Object.entries(raw)) {
    if (!isRecord(entry) || entry.disabled === true) continue;
    const id = asString(entry.modelID) || key;
    const limit = isRecord(entry.limit) ? entry.limit : {};
    const capabilities = isRecord(entry.capabilities) ? entry.capabilities : {};
    const explicitInput = Array.isArray(capabilities.input)
      ? capabilities.input.filter((item): item is string => typeof item === "string")
      : undefined;
    const reasoningCapability = isRecord(capabilities.reasoning)
      ? capabilities.reasoning.supported
      : undefined;
    models.push({
      id,
      name: asString(entry.name) || id,
      reasoning:
        entry.reasoning === true || reasoningCapability === true ? true : undefined,
      input:
        explicitInput ??
        (entry.attachment === true
          ? ["text", "image"]
          : entry.attachment === false
            ? ["text"]
            : undefined),
      contextWindow: positiveInt(limit.context),
      maxTokens: positiveInt(limit.output),
    });
  }
  return models;
}

function opencodeProtocol(packageName: string, canonical: string, baseUrl: string): string {
  const value = `${packageName} ${canonical}`.toLowerCase();
  if (value.includes("openai-compatible")) return "openai-completions";
  if (value.includes("anthropic")) return "anthropic-messages";
  if (value.includes("google") || value.includes("gemini")) return "google-generative-ai";
  if (value.includes("responses")) return "openai-responses";
  return normalizeProtocol("", baseUrl);
}

function opencodeConfigFiles(dir: string): string[] {
  return ["opencode.json", "opencode.jsonc"].map((name) => join(dir, name));
}

/** opencode reads every config from cwd up to the filesystem root. */
function ancestorDirs(cwd: string): string[] {
  const chain: string[] = [];
  let dir = resolve(cwd);
  for (;;) {
    chain.unshift(dir);
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return chain;
}

function opencodePaths(options: {
  home: string;
  cwd?: string;
  env: NodeJS.ProcessEnv;
}): string[] {
  // Electron reserves XDG_CONFIG_HOME for Pi extension state, so read the
  // conventional roots and allow explicit overrides for people who moved them.
  const configHome =
    asString(options.env.PI_WORKBENCH_IMPORT_CONFIG_HOME) || join(options.home, ".config");
  const paths = opencodeConfigFiles(join(configHome, "opencode"));
  if (options.cwd) {
    // Direct configs merge farthest → closest, then every `.opencode` config
    // overrides them in the same order.
    const dirs = ancestorDirs(options.cwd);
    for (const dir of dirs) paths.push(...opencodeConfigFiles(dir));
    for (const dir of dirs) paths.push(...opencodeConfigFiles(join(dir, ".opencode")));
  }
  const systemOverride = asString(options.env.PI_WORKBENCH_IMPORT_SYSTEM_DIR);
  if (systemOverride !== "off") {
    const systemDir =
      systemOverride ||
      (process.platform === "darwin"
        ? "/Library/Application Support/opencode"
        : process.platform === "win32"
          ? join(process.env.ProgramData ?? "C:\\ProgramData", "opencode")
          : "/etc/opencode");
    paths.push(...opencodeConfigFiles(systemDir));
  }
  return [...new Set(paths.map((path) => resolve(path)))];
}

/**
 * opencode merges objects recursively and replaces arrays, so a project config
 * can override just `settings.baseURL` or one model's `limit` without dropping
 * the rest of the global definition.
 */
function mergeEntry(
  previous: Record<string, unknown>,
  next: Record<string, unknown>,
): Record<string, unknown> {
  const merged: Record<string, unknown> = { ...previous };
  for (const [key, value] of Object.entries(next)) {
    const left = previous[key];
    merged[key] = isRecord(left) && isRecord(value) ? mergeEntry(left, value) : value;
  }
  return merged;
}

/**
 * opencode merges every config file from lowest to highest precedence. We do
 * the same so a project override can inherit the global provider definition.
 */
async function readOpencodeProviders(
  options: { home: string; cwd?: string; env: NodeJS.ProcessEnv },
  files: string[],
  errors: string[],
): Promise<Map<string, { entry: Record<string, unknown>; path: string }>> {
  const providers = new Map<string, { entry: Record<string, unknown>; path: string }>();
  // `disabled_providers` is a root-level list, so it applies after every config
  // has been merged — the provider may be defined in a different file.
  const disabled = new Set<string>();
  for (const path of opencodePaths(options)) {
    if (!existsSync(path)) continue;
    files.push(path);
    const parsed = await readJsoncFile(path, errors);
    if (!isRecord(parsed)) continue;
    if (Array.isArray(parsed.disabled_providers)) {
      for (const id of parsed.disabled_providers) {
        if (typeof id === "string") disabled.add(id);
      }
    }
    // New schema (`providers`) and the older singular form are both valid. The
    // new form wins when a file defines the same id twice, and also decides the
    // listing order so imported entries stay predictable.
    const entries = new Map<string, Record<string, unknown>>();
    for (const key of ["providers", "provider"]) {
      const block = parsed[key];
      if (!isRecord(block)) continue;
      for (const [id, entry] of Object.entries(block)) {
        if (isRecord(entry) && !entries.has(id)) entries.set(id, entry);
      }
    }
    for (const [id, entry] of entries) {
      const previous = providers.get(id);
      providers.set(id, {
        path,
        entry: previous ? mergeEntry(previous.entry, entry) : entry,
      });
    }
  }
  for (const [id, current] of providers) {
    if (!disabled.has(id)) continue;
    providers.set(id, { ...current, entry: { ...current.entry, enabled: false } });
  }
  return providers;
}

type RawCandidate = Omit<ProviderImportCandidate, "id"> & { rawId: string };

type SourceRunner = (context: {
  home: string;
  profileDir: string;
  cwd?: string;
  env: NodeJS.ProcessEnv;
}) => Promise<{
  candidates: RawCandidate[];
  files: string[];
  errors: string[];
}>;

const piSource: SourceRunner = async ({ home, profileDir, env }) => {
  const files: string[] = [];
  const errors: string[] = [];
  const candidates: RawCandidate[] = [];
  const paths = [join(profileDir, "models.json"), join(home, ".pi", "agent", "models.json")];

  for (const modelsPath of new Set(paths.map((path) => resolve(path)))) {
    if (!existsSync(modelsPath)) continue;
    files.push(modelsPath);
    const parsed = await readJsoncFile(modelsPath, errors);
    if (!isRecord(parsed)) continue;
    const providers = isRecord(parsed.providers) ? parsed.providers : parsed;
    const authPath = join(dirname(modelsPath), "auth.json");
    const authRaw = await readJsoncFile(authPath, errors);
    const auth = isRecord(authRaw) ? authRaw : {};
    for (const [rawId, entry] of Object.entries(providers)) {
      if (!isRecord(entry)) continue;
      const baseUrl = substitute(asString(entry.baseUrl), env, dirname(modelsPath), home);
      if (!baseUrl) {
        errors.push(`${modelsPath}: ${rawId} has no baseUrl`);
        continue;
      }
      const authEntry = isRecord(auth[rawId]) ? auth[rawId] : undefined;
      const authKey = authEntry && authEntry.type === "api" ? asString(authEntry.key) : "";
      candidates.push({
        source: "pi",
        path: modelsPath,
        name: asString(entry.name) || rawId,
        api: normalizeProtocol(asString(entry.api), baseUrl),
        baseUrl,
        apiKey: asString(entry.apiKey) || authKey,
        enabled: entry.enabled !== false,
        models: piModels(entry.models),
        rawId,
      });
    }
  }
  return { candidates, files, errors };
};

const opencodeSource: SourceRunner = async ({ home, cwd, env }) => {
  const files: string[] = [];
  const errors: string[] = [];
  const candidates: RawCandidate[] = [];
  const dataHome =
    asString(env.PI_WORKBENCH_IMPORT_DATA_HOME) || join(home, ".local", "share");
  const authRaw = await readJsoncFile(join(dataHome, "opencode", "auth.json"), errors);
  const auth = isRecord(authRaw) ? authRaw : {};
  const providers = await readOpencodeProviders({ home, cwd, env }, files, errors);

  for (const [rawId, { entry, path }] of providers) {
    // `disabled_providers` and `disabled: true` mean the user turned the
    // provider off; offering it in the importer would only add noise.
    if (entry.enabled === false || entry.disabled === true) continue;
    const settings = isRecord(entry.settings) ? entry.settings : {};
    const legacy = isRecord(entry.options) ? entry.options : {};
    const baseUrl = substitute(
      asString(settings.baseURL) ||
        asString(settings.baseUrl) ||
        asString(legacy.baseURL) ||
        asString(legacy.baseUrl),
      env,
      dirname(path),
      home,
    );
    if (!baseUrl) {
      errors.push(`${path}: ${rawId} has no baseURL`);
      continue;
    }
    const authEntry = isRecord(auth[rawId]) ? auth[rawId] : undefined;
    const authKey = authEntry && authEntry.type === "api" ? asString(authEntry.key) : "";
    const envKey = Array.isArray(entry.env)
      ? entry.env
          .map((name) => (typeof name === "string" ? asString(env[name]) : ""))
          .find(Boolean) ?? ""
      : "";
    candidates.push({
      source: "opencode",
      path,
      name: asString(entry.name) || rawId,
      api: opencodeProtocol(
        asString(entry.package) || asString(entry.npm),
        asString(entry.canonical),
        baseUrl,
      ),
      baseUrl,
      apiKey:
        substitute(asString(settings.apiKey) || asString(legacy.apiKey), env, dirname(path), home) ||
        envKey ||
        authKey,
      enabled: true,
      models: opencodeModels(entry.models),
      rawId,
    });
  }
  return { candidates, files, errors };
};

/** Add new importers here; the UI reads `sources` from the scan result. */
const SOURCES: { id: ProviderImportSource; run: SourceRunner }[] = [
  { id: "pi", run: piSource },
  { id: "opencode", run: opencodeSource },
];

/**
 * Reads provider configs from other local tools without registering anything.
 * The caller decides which sources to scan and what to import; source files
 * stay untouched.
 */
export async function scanProviderImports(options: {
  home: string;
  profileDir: string;
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  sources?: ProviderImportSource[];
}): Promise<ProviderImportScan> {
  const env = options.env ?? process.env;
  const wanted = new Set(
    options.sources?.length ? options.sources : SOURCES.map((source) => source.id),
  );
  const files: string[] = [];
  const errors: string[] = [];
  const candidates: ProviderImportCandidate[] = [];
  const sources: ProviderImportSourceInfo[] = [];
  const used = new Map<string, string>();

  for (const source of SOURCES) {
    const scanned = wanted.has(source.id);
    if (!scanned) {
      sources.push({ id: source.id, files: [], found: false, candidates: 0, scanned: false });
      continue;
    }
    const result = await source.run({
      home: options.home,
      profileDir: options.profileDir,
      cwd: options.cwd,
      env,
    });
    files.push(...result.files);
    errors.push(...result.errors);
    let count = 0;
    for (const candidate of result.candidates) {
      const { rawId, ...rest } = candidate;
      const base = normalizeId(rawId);
      if (!base) {
        errors.push(`${candidate.path}: provider id "${rawId}" cannot be imported`);
        continue;
      }
      if (base === "workbench") {
        errors.push(`${candidate.path}: "${rawId}" is the built-in gateway id`);
        continue;
      }
      if (candidate.models.length === 0) {
        errors.push(`${candidate.path}: ${base} has no models`);
        continue;
      }
      if (used.get(base) === candidate.baseUrl) continue;
      let id = base;
      if (used.has(base)) {
        let suffix = 2;
        while (used.has(`${base}-${suffix}`)) suffix += 1;
        id = `${base}-${suffix}`;
      }
      used.set(id, candidate.baseUrl);
      used.set(base, used.get(base) ?? candidate.baseUrl);
      candidates.push({ ...rest, id });
      count += 1;
    }
    sources.push({
      id: source.id,
      files: result.files,
      found: result.files.length > 0,
      candidates: count,
      scanned: true,
    });
  }

  return { candidates, files, errors, sources };
}
