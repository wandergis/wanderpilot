import { protocol } from "electron";
import { existsSync } from "node:fs";
import { open, readFile, stat } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";
import { Readable } from "node:stream";
import type { PluginSnapshot } from "@wanderpilot/plugin-api";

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

/**
 * Every scheme this app owns, new name first.
 *
 * The `piw-` spellings are the pre-rename names. They stay registered as
 * read-only aliases: a plugin installed before the rename, an artifact
 * recorded with a `piw-media://` src, or a bookmarked preview all keep working.
 * Nothing emits the old names any more.
 */
export const PLUGIN_SCHEMES = ["wander-plugin", "piw-plugin"] as const;
export const MEDIA_SCHEMES = ["wander-media", "piw-media"] as const;

export function registerPluginScheme(): void {
  protocol.registerSchemesAsPrivileged(
    PLUGIN_SCHEMES.map((scheme) => ({
      scheme,
      privileges: {
        standard: true,
        secure: true,
        supportFetchAPI: true,
        corsEnabled: true,
        stream: true,
      },
    })),
  );
}

export function handlePluginProtocol(getPlugins: () => PluginSnapshot[]): void {
  for (const scheme of PLUGIN_SCHEMES) handlePluginScheme(scheme, getPlugins);
}

function handlePluginScheme(
  scheme: string,
  getPlugins: () => PluginSnapshot[],
): void {
  protocol.handle(scheme, async (request) => {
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

/**
 * The one media extension list. `workbench.ts` derives its classification
 * sets from this, so a new container only has to be added here.
 */
export const MEDIA_MIME: Record<string, string> = {
  ".mp4": "video/mp4",
  ".m4v": "video/mp4",
  ".mov": "video/quicktime",
  ".webm": "video/webm",
  ".ogv": "video/ogg",
  ".mkv": "video/x-matroska",
  ".avi": "video/x-msvideo",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".m4a": "audio/mp4",
  ".aac": "audio/aac",
  ".flac": "audio/flac",
  ".ogg": "audio/ogg",
  ".oga": "audio/ogg",
  ".opus": "audio/opus",
};

export function registerMediaScheme(): void {
  protocol.registerSchemesAsPrivileged(
    MEDIA_SCHEMES.map((scheme) => ({
      scheme,
      privileges: {
        standard: true,
        secure: true,
        supportFetchAPI: true,
        corsEnabled: true,
        // Range requests are what make a video seekable: the element asks for a
        // byte window instead of pulling the whole file into memory.
        stream: true,
      },
    })),
  );
}

/**
 * Serves local video and audio to the renderer.
 *
 * The page itself is `http://localhost` in dev and `file://` in a packaged
 * build, so it cannot point an element at an arbitrary absolute path. This
 * scheme resolves a path only when it is a media file the caller can already
 * see, and answers Range requests so seeking works.
 */
export function handleMediaProtocol(allowed: (path: string) => boolean): void {
  for (const scheme of MEDIA_SCHEMES) handleMediaScheme(scheme, allowed);
}

function handleMediaScheme(scheme: string, allowed: (path: string) => boolean): void {
  protocol.handle(scheme, async (request) => {
    const url = new URL(request.url);
    const target = resolve(decodeURIComponent(url.pathname.replace(/^\/+/, "/")));
    if (!allowed(target)) return new Response("Not allowed", { status: 403 });
    let info;
    try {
      info = await stat(target);
    } catch {
      return new Response("Not found", { status: 404 });
    }
    if (!info.isFile()) return new Response("Not a file", { status: 404 });
    const type = MEDIA_MIME[extname(target).toLowerCase()];
    if (!type) return new Response("Not a media file", { status: 415 });

    const headers: Record<string, string> = {
      "content-type": type,
      "accept-ranges": "bytes",
      "access-control-allow-origin": "*",
      "cache-control": "no-cache",
    };
    const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get("range") ?? "");
    if (!range) {
      headers["content-length"] = String(info.size);
      const body = await readFile(target);
      return new Response(body, { status: 200, headers });
    }

    // `bytes=N-` (open ended) is by far the common case; a suffix range
    // (`-N`, last N bytes) is only used by players probing the container.
    const [, rawStart, rawEnd] = range;
    let start: number;
    let end: number;
    if (rawStart === "") {
      const suffix = Number(rawEnd || 0);
      start = Math.max(0, info.size - suffix);
      end = info.size - 1;
    } else {
      start = Number(rawStart);
      end = rawEnd ? Math.min(Number(rawEnd), info.size - 1) : info.size - 1;
    }
    if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= info.size) {
      return new Response("Range not satisfiable", {
        status: 416,
        headers: { "content-range": `bytes */${info.size}` },
      });
    }
    const length = end - start + 1;
    headers["content-length"] = String(length);
    headers["content-range"] = `bytes ${start}-${end}/${info.size}`;
    // The read stream owns the descriptor: it closes on end, error or cancel.
    const handle = await open(target, "r");
    const body = handle.createReadStream({ start, end });
    return new Response(Readable.toWeb(body) as ReadableStream, { status: 206, headers });
  });
}
