import type { ChatBlockMatch, ChatBlockModule, PluginSnapshot } from "@wanderpilot/plugin-api";

const cache = new Map<string, Promise<ChatBlockModule>>();

export function chatBlockUrl(plugin: PluginSnapshot, entry: string): string {
  const version = encodeURIComponent(`${plugin.version}-${plugin.dir}`);
  return `wander-plugin://${plugin.id}/${entry}?v=${version}`;
}

/**
 * Loads a chat block module once per plugin version. Uninstalling a plugin
 * drops its modules on the next reload; the resolver already stopped matching
 * it, so the shell falls back to its own card.
 */
export function loadChatBlock(match: ChatBlockMatch): Promise<ChatBlockModule> {
  const key = `${match.plugin.id}:${match.contribution.entry}:${match.plugin.version}`;
  const cached = cache.get(key);
  if (cached) return cached;
  const pending = import(
    /* @vite-ignore */ chatBlockUrl(match.plugin, match.contribution.entry)
  ) as Promise<ChatBlockModule>;
  cache.set(key, pending);
  void pending.catch(() => cache.delete(key));
  return pending;
}
