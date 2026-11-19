import type { ChatBlockMatch, ChatItem, PluginSnapshot } from "./types";

/**
 * Collects chat block renderers from active or lazily-loaded plugins. Ordering
 * is stable so a lower `order` wins, and plugin id breaks ties deterministically.
 */
export function chatBlockContributions(plugins: PluginSnapshot[]): ChatBlockMatch[] {
  return plugins
    .filter(
      (plugin) =>
        (plugin.status === "active" || plugin.status === "inactive") && plugin.enabled,
    )
    .flatMap((plugin) =>
      (plugin.contributions.chatBlocks ?? []).map((contribution) => ({
        plugin,
        contribution,
      })),
    )
    .sort((a, b) => {
      if (a.contribution.order !== b.contribution.order) {
        return a.contribution.order - b.contribution.order;
      }
      return a.plugin.id.localeCompare(b.plugin.id);
    });
}

/**
 * Resolves which plugin owns a conversation item. Tool items match on tool
 * name, custom blocks match on their declared block name. The shell renders a
 * built-in fallback when nothing matches, so uninstalling a renderer is safe.
 */
export function resolveChatBlock(
  item: ChatItem,
  plugins: PluginSnapshot[],
): ChatBlockMatch | undefined {
  const matches = chatBlockContributions(plugins);
  if (item.kind === "tool") {
    return matches.find((match) => match.contribution.tools?.includes(item.name));
  }
  if (item.kind === "block") {
    return matches.find((match) => match.contribution.block === item.block);
  }
  return undefined;
}
