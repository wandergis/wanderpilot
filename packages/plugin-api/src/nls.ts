import type { Locale } from "./i18n";
import type { PluginManifest } from "./manifest";

/**
 * `plugin.nls.json` shape: locale → key → string. `en` is the fallback used
 * when the active locale misses a key.
 */
export type PluginNls = Partial<Record<Locale, Record<string, string>>> & {
  en?: Record<string, string>;
};

const PLACEHOLDER = /^%([A-Za-z0-9_.-]+)%$/;

/** Accepts unknown JSON and keeps only locale → string-map entries. */
export function parsePluginNls(value: unknown): PluginNls | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const catalog: PluginNls = {};
  for (const [locale, messages] of Object.entries(value as Record<string, unknown>)) {
    if (!messages || typeof messages !== "object" || Array.isArray(messages)) continue;
    const strings: Record<string, string> = {};
    for (const [key, text] of Object.entries(messages as Record<string, unknown>)) {
      if (typeof text === "string") strings[key] = text;
    }
    if (Object.keys(strings).length > 0) catalog[locale as Locale] = strings;
  }
  return Object.keys(catalog).length > 0 ? catalog : undefined;
}

function resolveValue(
  value: string | undefined,
  nls: PluginNls,
  locale: Locale,
): string | undefined {
  if (value === undefined) return undefined;
  const match = PLACEHOLDER.exec(value.trim());
  if (!match) return value;
  const key = match[1]!;
  return nls[locale]?.[key] ?? nls.en?.[key] ?? key;
}

/**
 * Replaces whole-string `%key%` placeholders with the catalog value for
 * `locale`, falling back to English and finally to the bare key. Non-display
 * fields (ids, paths, activation events) are never touched.
 */
export function localizeManifest(
  manifest: PluginManifest,
  nls: PluginNls | undefined,
  locale: Locale,
): PluginManifest {
  if (!nls) return manifest;
  const t = (value: string | undefined) => resolveValue(value, nls, locale);
  const contributes = manifest.contributes;
  const configuration = contributes.configuration
    ? {
        ...contributes.configuration,
        title: t(contributes.configuration.title),
        description: t(contributes.configuration.description),
        properties: Object.fromEntries(
          Object.entries(contributes.configuration.properties).map(([key, property]) => [
            key,
            {
              ...property,
              title: t(property.title),
              description: t(property.description),
            },
          ]),
        ),
      }
    : undefined;

  return {
    ...manifest,
    name: t(manifest.name) ?? manifest.name,
    description: t(manifest.description) ?? manifest.description,
    contributes: {
      ...contributes,
      commands: contributes.commands.map((command) => ({
        ...command,
        title: t(command.title) ?? command.title,
        description: t(command.description),
      })),
      ui: contributes.ui.map((item) => ({ ...item, title: t(item.title) })),
      context: contributes.context.map((item) => ({
        ...item,
        title: t(item.title) ?? item.title,
      })),
      menus: contributes.menus.map((item) => ({ ...item, title: t(item.title) })),
      fileViewers: contributes.fileViewers.map((item) => ({
        ...item,
        title: t(item.title),
      })),
      artifactRenderers: contributes.artifactRenderers.map((item) => ({
        ...item,
        title: t(item.title),
      })),
      configuration,
    },
  };
}
