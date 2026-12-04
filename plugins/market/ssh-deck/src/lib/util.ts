import type { PanelApi, Reply } from "../types";

/** Unwraps the `{ ok, data }` envelope the main module always replies with. */
export async function call<T>(api: PanelApi, channel: string, payload?: unknown): Promise<T> {
  const reply = (await api.rpc.invoke(channel, payload)) as Reply<T> | undefined;
  if (!reply || typeof reply !== "object") throw new Error("连接断开：主进程没有响应");
  if (!reply.ok) {
    const error = new Error(reply.error);
    (error as Error & { code?: string; detail?: unknown }).code = reply.code;
    (error as Error & { code?: string; detail?: unknown }).detail = reply.detail;
    throw error;
  }
  return reply.data;
}

export const errorCode = (error: unknown): string | undefined =>
  (error as { code?: string } | undefined)?.code;

export const errorDetail = (error: unknown): { fingerprint?: string; hostname?: string } | undefined =>
  (error as { detail?: { fingerprint?: string; hostname?: string } } | undefined)?.detail;

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function base64ToBytes(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export function textToBase64(text: string): string {
  return bytesToBase64(new TextEncoder().encode(text));
}

export function formatBytes(value: number | undefined): string {
  if (!value || value < 0) return "—";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let size = value;
  let unit = 0;
  while (size >= 1024 && unit < units.length - 1) {
    size /= 1024;
    unit += 1;
  }
  return `${size >= 10 || unit === 0 ? Math.round(size) : size.toFixed(1)} ${units[unit]}`;
}

export function formatAgo(at: number | undefined): string {
  if (!at) return "";
  const diff = Date.now() - at;
  if (diff < 60_000) return "刚刚";
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} 分钟前`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} 小时前`;
  if (diff < 30 * 86_400_000) return `${Math.floor(diff / 86_400_000)} 天前`;
  return new Date(at).toLocaleDateString();
}

export function formatTime(at: number | undefined): string {
  if (!at) return "—";
  const date = new Date(at);
  return `${date.getMonth() + 1}/${date.getDate()} ${String(date.getHours()).padStart(2, "0")}:${String(
    date.getMinutes(),
  ).padStart(2, "0")}`;
}

/** "12.3" for 12.34 — used for latency and percentages. */
export const round = (value: number, digits = 0): string => value.toFixed(digits);

export function percent(used: number | undefined, total: number | undefined): number {
  if (!used || !total) return 0;
  return Math.min(100, Math.round((used / total) * 100));
}

export function sshCommand(host: { user: string; hostname: string; port: number; identityFile?: string }): string {
  const key = host.identityFile ? `-i ${host.identityFile} ` : "";
  const port = host.port && host.port !== 22 ? `-p ${host.port} ` : "";
  return `ssh ${key}${port}${host.user}@${host.hostname}`;
}

export function joinPath(dir: string, name: string): string {
  return `${dir.replace(/\/+$/, "")}/${name}`;
}

export function parentPath(path: string): string {
  const clean = path.replace(/\/+$/, "") || "/";
  const index = clean.lastIndexOf("/");
  return index <= 0 ? "/" : clean.slice(0, index);
}

export function fileName(path: string): string {
  const parts = path.split("/").filter(Boolean);
  return parts[parts.length - 1] ?? path;
}
/**
 * Terminal font stack for this panel, following the workbench's own setting.
 *
 * The host's terminal has a font picker; this panel talks to the same shells and
 * has to render the same glyphs. Using `--font-mono` (a UI monospace) meant a
 * prompt with a Nerd Font powerline segment drew tofu boxes here and correctly
 * one panel over — the same bytes, two answers.
 *
 * The default is the Nerd-capable stack rather than the plain one, matching what
 * the terminal plugin falls back to when nobody has chosen: a font that cannot
 * draw the prompt is a broken terminal, not a minimal one.
 */
const NERD_STACK =
  '"JetBrainsMono Nerd Font", "JetBrainsMonoNL Nerd Font", "Hack Nerd Font", "MesloLGS NF", "Symbols Nerd Font Mono", "Symbols Nerd Font", "JetBrains Mono", Menlo, monospace';

/** Presets by key, mirroring `plugins/builtin/shared/fonts.mjs` in the host. */
const TERMINAL_FONTS: Record<string, string> = {
  plex: '"IBM Plex Mono", "SFMono-Regular", Menlo, monospace',
  sf: '"SFMono-Regular", Menlo, monospace',
  menlo: "Menlo, monospace",
  jetbrains: '"JetBrains Mono", Menlo, monospace',
  nerd: NERD_STACK,
};

/**
 * Turns a stored setting into a CSS stack.
 *
 * A preset key, a bare family name, or a full stack are all accepted, because
 * that is what the host stores — the setting is a free-text field with presets,
 * not an enum.
 */
export function terminalFontStack(value: unknown): string {
  const raw = typeof value === "string" ? value.trim() : "";
  if (!raw) return NERD_STACK;
  if (TERMINAL_FONTS[raw]) return TERMINAL_FONTS[raw];
  if (raw.includes(",")) return raw;
  // A bare family keeps the Nerd fallbacks, so powerline glyphs still resolve
  // when the named font lacks them.
  return `"${raw}", "Symbols Nerd Font Mono", "Symbols Nerd Font", Menlo, monospace`;
}
