import { matchProviderBrand, providerBrandSvg } from "@pi-workbench/plugin-api/provider-brands";

/**
 * Paints a provider mark from the generated @lobehub/icons catalog.
 *
 * The catalog renders to plain SVG at build time, so this component does not
 * pull React icon components (or the 140-icon barrel) into the renderer.
 */
export function ProviderBrandMark({
  provider,
  name,
  size = 12,
  className,
}: {
  provider?: string;
  name?: string;
  size?: number;
  className?: string;
}) {
  const brand = matchProviderBrand({ id: provider, name: name ?? provider });
  return (
    <span
      className={`provider-brand-mark${className ? ` ${className}` : ""}`}
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: providerBrandSvg(brand, size) }}
    />
  );
}
