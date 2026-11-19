import { protocol } from "electron";
import { existsSync } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";
import type { PluginSnapshot } from "@pi-workbench/plugin-api";

const MIME: Record<string, string> = {
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".cjs": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".html": "text/html",
};

export function registerPluginScheme(): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: "piw-plugin",
      privileges: {
        standard: true,
        secure: true,
        supportFetchAPI: true,
        corsEnabled: true,
        stream: true,
      },
    },
  ]);
}

export function handlePluginProtocol(getPlugins: () => PluginSnapshot[]): void {
  protocol.handle("piw-plugin", async (request) => {
    const url = new URL(request.url);
    const id = url.hostname;
    const plugin = getPlugins().find((item) => item.id === id);
    if (!plugin) return new Response("Plugin not found", { status: 404 });
    const relative = decodeURIComponent(url.pathname.replace(/^\/+/, ""));
    const root = resolve(plugin.dir);
    const file = resolve(root, relative);
    if (file !== root && !file.startsWith(root.endsWith(sep) ? root : `${root}${sep}`)) {
      return new Response("Invalid path", { status: 400 });
    }
    if (!existsSync(file)) return new Response("Not found", { status: 404 });
    const info = await stat(file);
    if (!info.isFile()) return new Response("Not a file", { status: 404 });
    const body = await readFile(file);
    return new Response(body, {
      status: 200,
      headers: {
        "content-type": MIME[extname(file)] ?? "application/octet-stream",
        "access-control-allow-origin": "*",
        "cache-control": "no-cache",
      },
    });
  });
}
