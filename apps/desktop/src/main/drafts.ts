export const MAX_DRAFTS = 50;
export const MAX_DRAFT_LENGTH = 20_000;

/**
 * Composer drafts are keyed by session id and live in `settings.json`.
 * Keep the stored map bounded so a long-lived install cannot grow it without
 * limit, and drop keys that are not session ids.
 */
export function sanitizeDrafts(input: unknown): Record<string, string> {
  if (!input || typeof input !== "object" || Array.isArray(input)) return {};
  const entries = Object.entries(input as Record<string, unknown>)
    .filter(
      ([key, value]) =>
        /^[\w.-]{1,128}$/.test(key) && typeof value === "string" && value.length > 0,
    )
    .map(([key, value]) => [key, (value as string).slice(0, MAX_DRAFT_LENGTH)] as const)
    .slice(-MAX_DRAFTS);
  return Object.fromEntries(entries);
}
