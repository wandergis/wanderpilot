/**
 * The providers plugin keeps its validation in a plain `.mjs` module so the UI,
 * the plugin process and this main process can share one implementation. It has no
 * type declarations of its own; this is the shape the import path relies on.
 */
declare module "*provider-spec.mjs" {
  export function normalizeProvider(
    raw: unknown,
    options?: { requireModels?: boolean },
  ): { errors?: string[]; provider?: { id: string; name: string; baseUrl: string } };
  export function normalizeProviders(value: unknown): Array<{ id: string }>;
}
