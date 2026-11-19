const MODIFIERS = new Set(["mod", "cmd", "command", "meta", "ctrl", "control", "alt", "option", "shift"]);

export function normalizeBinding(raw: string): string | undefined {
  const parts = raw
    .split("+")
    .map((part) => part.trim())
    .filter(Boolean);
  if (parts.length === 0) return undefined;
  const key = parts.pop();
  if (!key || MODIFIERS.has(key.toLowerCase())) return undefined;
  const mods = new Set<string>();
  for (const part of parts) {
    const lower = part.toLowerCase();
    if (lower === "mod" || lower === "cmd" || lower === "command" || lower === "meta") {
      mods.add("Mod");
    } else if (lower === "ctrl" || lower === "control") {
      mods.add("Ctrl");
    } else if (lower === "alt" || lower === "option") {
      mods.add("Alt");
    } else if (lower === "shift") {
      mods.add("Shift");
    } else {
      return undefined;
    }
  }
  const ordered = ["Mod", "Ctrl", "Alt", "Shift"].filter((mod) => mods.has(mod));
  return [...ordered, key.length === 1 ? key.toUpperCase() : key].join("+");
}

export function duplicateBinding(
  entries: Array<{ id: string; keybinding?: string }>,
): string | undefined {
  const seen = new Map<string, string>();
  for (const entry of entries) {
    if (!entry.keybinding) continue;
    const key = entry.keybinding.toLowerCase();
    const previous = seen.get(key);
    if (previous) return `${entry.keybinding} (${previous} and ${entry.id})`;
    seen.set(key, entry.id);
  }
  return undefined;
}
