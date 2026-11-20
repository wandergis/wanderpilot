/**
 * Validation shared by the form and the raw-JSON MCP editors.
 *
 * Pi accepts stdio entries (`command` + `args` + `env`) and streamable HTTP
 * entries (`url` + `headers`). Legacy SSE entries are rejected by Pi itself, so
 * the editors reject them here with a message instead of writing a server that
 * cannot connect. JSON mode keeps unknown keys (`oauth`, `exposure`, `cwd`, …)
 * untouched so anything Pi supports stays expressible without a UI field.
 */

const NAME_PATTERN = /^[a-zA-Z0-9_-]{1,64}$/;
const TRANSPORTS = new Set(["stdio", "http", "streamable-http"]);

export type McpJsonEntries = Record<string, Record<string, unknown>>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function assertMcpServerName(name: string): void {
  if (!NAME_PATTERN.test(name)) {
    throw new Error("Server name must be 1-64 letters, digits, dash or underscore.");
  }
}

function assertStringMap(value: unknown, field: string): void {
  if (value === undefined) return;
  if (!isRecord(value)) throw new Error(`"${field}" must be an object of string values.`);
  for (const [key, entry] of Object.entries(value)) {
    if (!key.trim()) throw new Error(`"${field}" contains an empty key.`);
    if (typeof entry !== "string") {
      throw new Error(`"${field}.${key}" must be a string.`);
    }
  }
}

/** Throws the same errors the form and JSON editors surface inline. */
/**
 * Stores `entry` under `name`, dropping the previous key when the user renamed
 * a server.
 *
 * Entries are keyed by name, so a rename that only writes the new key leaves
 * the old one behind and the server silently appears twice. Renaming onto a
 * name that already exists is allowed on purpose — saving over an existing
 * server is how the form's "edit" behaves — but renaming from a name that no
 * longer exists is a bug in the caller, not something to paper over.
 */
export function putMcpServer<T>(
  servers: Record<string, T>,
  name: string,
  entry: T,
  previousName?: string,
): Record<string, T> {
  const next = { ...servers };
  const previous = previousName?.trim();
  if (previous && previous !== name) {
    if (!(previous in next)) {
      throw new Error(`No MCP server named "${previous}".`);
    }
    delete next[previous];
  }
  next[name] = entry;
  return next;
}

export function assertValidMcpEntry(name: string, entry: Record<string, unknown>): void {
  assertMcpServerName(name);
  const declared = typeof entry.type === "string" ? entry.type.toLowerCase() : undefined;
  if (declared === "sse") {
    throw new Error(
      `"${name}" uses legacy SSE, which Pi does not support. Use a streamable HTTP URL instead.`,
    );
  }
  if (declared !== undefined && !TRANSPORTS.has(declared)) {
    throw new Error(`"${name}" has an unsupported type "${declared}".`);
  }

  const hasCommand = entry.command !== undefined;
  const hasUrl = entry.url !== undefined;
  if (hasCommand && hasUrl) {
    throw new Error(`"${name}" must use either command or url, not both.`);
  }
  if (!hasCommand && !hasUrl) {
    throw new Error(`"${name}" needs a command (stdio) or a url (HTTP).`);
  }

  if (hasCommand) {
    if (typeof entry.command !== "string" || !entry.command.trim()) {
      throw new Error(`"${name}.command" must be a non-empty string.`);
    }
    if (entry.args !== undefined) {
      if (!Array.isArray(entry.args) || entry.args.some((arg) => typeof arg !== "string")) {
        throw new Error(`"${name}.args" must be an array of strings.`);
      }
    }
    assertStringMap(entry.env, `${name}.env`);
  } else {
    if (typeof entry.url !== "string" || !/^https?:\/\//.test(entry.url)) {
      throw new Error(`"${name}.url" must be an http(s) URL.`);
    }
    assertStringMap(entry.headers, `${name}.headers`);
  }

  if (entry.timeout !== undefined) {
    if (typeof entry.timeout !== "number" || !Number.isFinite(entry.timeout) || entry.timeout <= 0) {
      throw new Error(`"${name}.timeout" must be a positive number of seconds.`);
    }
  }
}

/**
 * Accepts a full `{ "mcpServers": { ... } }` document, a bare map of
 * `{ "name": { ... } }`, or one named entry. Returns validated entries ready to
 * merge into the profile config.
 */
export function parseMcpJsonInput(raw: string): McpJsonEntries {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    throw new Error(`Invalid JSON: ${error instanceof Error ? error.message : String(error)}`, {
      cause: error,
    });
  }
  if (!isRecord(parsed)) throw new Error("Expected a JSON object.");

  const nested = parsed.mcpServers;
  if (nested !== undefined) {
    if (!isRecord(nested)) throw new Error('"mcpServers" must be an object.');
    return validateEntries(nested);
  }
  if (
    typeof parsed.name === "string" &&
    (parsed.command !== undefined || parsed.url !== undefined)
  ) {
    const { name, ...entry } = parsed;
    assertMcpServerName(name);
    assertValidMcpEntry(name, entry);
    return { [name]: entry };
  }
  return validateEntries(parsed);
}

function validateEntries(candidates: Record<string, unknown>): McpJsonEntries {
  const result: McpJsonEntries = {};
  for (const [name, value] of Object.entries(candidates)) {
    if (!isRecord(value)) throw new Error(`"${name}" must be an object.`);
    assertValidMcpEntry(name, value);
    result[name] = { ...value };
  }
  if (Object.keys(result).length === 0) {
    throw new Error("No MCP servers found in this JSON.");
  }
  return result;
}

/**
 * Splits a terminal-style command line into Pi's `command` + `args` pair.
 * Quotes group arguments; backslashes escape the next character.
 */
export function splitCommandLine(line: string): { command: string; args: string[] } {
  const tokens: string[] = [];
  let current = "";
  let started = false;
  let quote: "'" | '"' | undefined;
  let escaped = false;

  for (const char of line.trim()) {
    if (escaped) {
      current += char;
      started = true;
      escaped = false;
      continue;
    }
    if (char === "\\" && quote !== "'") {
      escaped = true;
      continue;
    }
    if (quote) {
      if (char === quote) quote = undefined;
      else current += char;
      started = true;
      continue;
    }
    if (char === "'" || char === '"') {
      quote = char;
      started = true;
      continue;
    }
    if (/\s/.test(char)) {
      if (started) {
        tokens.push(current);
        current = "";
        started = false;
      }
      continue;
    }
    current += char;
    started = true;
  }

  if (escaped) current += "\\";
  if (quote) throw new Error("The command line has an unterminated quote.");
  if (started) tokens.push(current);
  if (tokens.length === 0) throw new Error("Command is empty.");
  const [command, ...args] = tokens;
  return { command: command!, args };
}
