import { readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { SessionManager } from "@earendil-works/pi-coding-agent";

type SessionInfo = Awaited<ReturnType<typeof SessionManager.list>>[number];
type Loader = (cwd: string, sessionDir: string) => Promise<SessionInfo[]>;

interface Entry {
  signature: string;
  sessions: SessionInfo[];
}

const cache = new Map<string, Entry>();
const inflight = new Map<string, Promise<SessionInfo[]>>();

/**
 * `SessionManager.list` parses every `.jsonl` in the shared session directory
 * on each call. A single switch asks for the same list several times (active
 * workspace, project counts, expanded groups), so cache by file fingerprint:
 * appends or new files change the signature, otherwise the parsed summaries
 * are reused.
 */
async function fingerprint(sessionDir: string): Promise<string> {
  let files: string[];
  try {
    files = (await readdir(sessionDir)).filter((file) => file.endsWith(".jsonl")).sort();
  } catch {
    return "missing";
  }
  const parts = await Promise.all(
    files.map(async (file) => {
      try {
        const info = await stat(join(sessionDir, file));
        return `${file}:${info.size}:${info.mtimeMs}`;
      } catch {
        return `${file}:gone`;
      }
    }),
  );
  return parts.join("|");
}

export async function listSessionsCached(
  cwd: string,
  sessionDir: string,
  loader: Loader = (target, dir) => SessionManager.list(target, dir),
): Promise<SessionInfo[]> {
  const key = `${sessionDir}::${cwd}`;
  const signature = await fingerprint(sessionDir);
  const hit = cache.get(key);
  if (hit?.signature === signature) return hit.sessions;

  const pendingKey = `${key}::${signature}`;
  const pending = inflight.get(pendingKey);
  if (pending) return pending;

  const request = loader(cwd, sessionDir)
    .then((sessions) => {
      cache.set(key, { signature, sessions });
      return sessions;
    })
    .finally(() => inflight.delete(pendingKey));
  inflight.set(pendingKey, request);
  return request;
}

export function invalidateSessionListCache(sessionDir?: string): void {
  if (!sessionDir) {
    cache.clear();
    return;
  }
  const prefix = `${sessionDir}::`;
  for (const key of cache.keys()) {
    if (key.startsWith(prefix)) cache.delete(key);
  }
}

export function resetSessionListCacheForTest(): void {
  cache.clear();
  inflight.clear();
}
