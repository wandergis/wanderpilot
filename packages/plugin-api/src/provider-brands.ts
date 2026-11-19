// The runtime half is plain ESM so the plugin main process can load it without
// a bundler. This file is the typed public surface for TS consumers.
// @ts-expect-error - the generated ESM module has no separate declaration.
import * as runtime from "./provider-brands.mjs";

export interface ProviderBrand {
  id: string;
  label: string;
  aliases: string[];
  viewBox: string;
  body: string;
}

export interface ProviderBrandInput {
  name?: string;
  id?: string;
  baseUrl?: string;
  api?: string;
}

export const PROVIDER_BRANDS = runtime.PROVIDER_BRANDS as ProviderBrand[];
export const GENERIC_PROVIDER_ICONS = runtime.GENERIC_PROVIDER_ICONS as ProviderBrand[];

export function matchProviderBrand(input?: ProviderBrandInput): string | undefined {
  return runtime.matchProviderBrand(input) as string | undefined;
}

export function isProviderIcon(id?: string): boolean {
  return runtime.isProviderIcon(id) as boolean;
}

export function providerBrandLabel(id?: string): string {
  return runtime.providerBrandLabel(id) as string;
}

export function providerBrand(id?: string): ProviderBrand | undefined {
  return runtime.providerBrand(id) as ProviderBrand | undefined;
}

export function providerBrandSvg(id?: string, size = 18): string {
  return runtime.providerBrandSvg(id, size) as string;
}
