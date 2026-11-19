import {
  DEFAULT_THEME_ID,
  EMERGENCY_THEME,
  type WorkbenchTheme,
  themeToCssVars,
} from "@pi-workbench/plugin-api";

/** Prefer the product default, then the first registered theme, then the emergency palette. */
export function defaultTheme(themes: WorkbenchTheme[]): WorkbenchTheme {
  return (
    themes.find((theme) => theme.id === DEFAULT_THEME_ID) ??
    themes[0] ??
    EMERGENCY_THEME
  );
}

export interface ThemeRegistryOptions {
  nativeThemes?: WorkbenchTheme[];
  activeId?: string;
  onChange?: (theme: WorkbenchTheme) => void;
}

export class ThemeRegistry {
  private readonly pluginThemes = new Map<string, WorkbenchTheme[]>();
  private readonly nativeThemes: WorkbenchTheme[];
  private activeId: string;
  private readonly onChange?: (theme: WorkbenchTheme) => void;

  constructor(options: ThemeRegistryOptions = {}) {
    this.nativeThemes = options.nativeThemes ?? [];
    this.activeId = options.activeId ?? EMERGENCY_THEME.id;
    this.onChange = options.onChange;
    this.ensureActive();
  }

  setPluginThemes(pluginId: string, themes: WorkbenchTheme[]): void {
    this.pluginThemes.set(pluginId, themes);
    this.ensureActive();
    this.onChange?.(this.getActive());
  }

  removePluginThemes(pluginId: string): void {
    this.pluginThemes.delete(pluginId);
    this.ensureActive();
    this.onChange?.(this.getActive());
  }

  list(): WorkbenchTheme[] {
    const seen = new Set<string>();
    const result: WorkbenchTheme[] = [];
    for (const theme of this.pluginThemes.values()) {
      for (const item of theme) {
        if (seen.has(item.id)) continue;
        seen.add(item.id);
        result.push(item);
      }
    }
    for (const theme of this.nativeThemes) {
      if (seen.has(theme.id)) continue;
      seen.add(theme.id);
      result.push(theme);
    }
    if (!seen.has(EMERGENCY_THEME.id)) result.push(EMERGENCY_THEME);
    return result.sort((a, b) => {
      if (a.source === b.source) return a.name.localeCompare(b.name);
      return a.source === "builtin" ? -1 : 1;
    });
  }

  get(id: string): WorkbenchTheme | undefined {
    return this.list().find((theme) => theme.id === id);
  }

  getActive(): WorkbenchTheme {
    return this.get(this.activeId) ?? EMERGENCY_THEME;
  }

  getActiveId(): string {
    return this.getActive().id;
  }

  setActive(id: string): WorkbenchTheme {
    const theme = this.get(id);
    if (!theme) throw new Error(`Unknown theme: ${id}`);
    this.activeId = theme.id;
    this.onChange?.(theme);
    return theme;
  }

  cycle(): WorkbenchTheme {
    const themes = this.list();
    const index = themes.findIndex((theme) => theme.id === this.getActiveId());
    const next = themes[(index + 1) % themes.length] ?? EMERGENCY_THEME;
    this.activeId = next.id;
    this.onChange?.(next);
    return next;
  }

  cssVars(): Record<string, string> {
    return themeToCssVars(this.getActive());
  }

  private ensureActive(): void {
    if (this.get(this.activeId)) return;
    const next = defaultTheme(this.list());
    this.activeId = next.id;
    this.onChange?.(next);
  }
}
