import { PROVIDER_BRANDS } from "./provider-icons.generated.mjs";

/**
 * Provider brand lookup shared by plugin UI and the app shell.
 *
 * The catalog is generated from @lobehub/icons at build time; this module only
 * matches a provider to a brand and renders its stored SVG body. It is plain
 * ESM on purpose: the plugin main process runs it without a bundler in dev.
 */
export { PROVIDER_BRANDS };

const BY_ID = new Map(PROVIDER_BRANDS.map((brand) => [brand.id, brand]));

export const GENERIC_PROVIDER_ICONS = [
  {
    id: "generic",
    label: "Generic",
    viewBox: "0 0 24 24",
    body: '<rect x="3" y="4" width="18" height="7" rx="2"/><rect x="3" y="13" width="18" height="7" rx="2"/><path d="M7 7.5h.01M7 16.5h.01" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>',
    aliases: [],
  },
];

const GENERIC_BY_ID = new Map(GENERIC_PROVIDER_ICONS.map((brand) => [brand.id, brand]));

const normalize = (value) =>
  String(value ?? "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "");

const hostOf = (value) => {
  try {
    return new URL(String(value ?? "")).hostname;
  } catch {
    return String(value ?? "");
  }
};

const bestMatch = (haystack) => {
  let best;
  for (const brand of PROVIDER_BRANDS) {
    for (const alias of brand.aliases) {
      if (alias.length < 2 || !haystack.includes(alias)) continue;
      if (!best || alias.length > best.length) best = { id: brand.id, length: alias.length };
    }
  }
  return best?.id;
};

/**
 * Matches the name / id first and only then the endpoint host and protocol.
 * A provider named "Claude" therefore keeps the Claude mark even when its base
 * URL happens to be a DeepSeek relay. The longest alias wins, so
 * `alibabacloud` beats `alibaba` and `zhipu` beats `zai`.
 */
export function matchProviderBrand({ name, id, baseUrl } = {}) {
  // Name is the user's intent, then the id they chose, then the endpoint.
  // The protocol (`openai-completions`, etc.) is a wire format, not a vendor.
  const tiers = [
    normalize(name),
    normalize(id),
    normalize([hostOf(baseUrl), baseUrl].filter(Boolean).join(" ")),
  ];
  for (const tier of tiers) {
    if (!tier) continue;
    const match = bestMatch(tier);
    if (match) return match;
  }
  return undefined;
}

export function isProviderIcon(id) {
  return BY_ID.has(String(id ?? "")) || GENERIC_BY_ID.has(String(id ?? ""));
}

export function providerBrandLabel(id) {
  return BY_ID.get(String(id ?? ""))?.label ?? GENERIC_BY_ID.get(String(id ?? ""))?.label ?? "";
}

export function providerBrand(id) {
  return BY_ID.get(String(id ?? ""));
}

export function providerBrandSvg(id, size = 18) {
  const brand = BY_ID.get(String(id ?? "")) ?? GENERIC_BY_ID.get("generic");
  return `<svg viewBox="${brand.viewBox}" width="${size}" height="${size}" fill="currentColor" fill-rule="evenodd" aria-hidden="true" focusable="false">${brand.body}</svg>`;
}
