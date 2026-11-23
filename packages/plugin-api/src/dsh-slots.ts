/**
 * The `slots` service: dsh's extension point, bridged onto ours.
 *
 * dsh plugins declare UI like this:
 *
 *     ctx.effect(() => ctx.slots.inject("sidebar.panellist", () =>
 *       ctx.slots.register(
 *         { name: "sidebar.panellist", id, order: 40, label: () => t("title") },
 *         Component,
 *       )));
 *
 * Two things happen here that are worth naming.
 *
 * **`inject` is a gate, not a subscription.** It asks "call this back once the
 * slot exists". In dsh that is a lifecycle promise; here every slot we support
 * already exists, so the callback runs immediately — but it is still wrapped in
 * the returned disposer, because the callback is what registers the component
 * and both must be undone together on unload.
 *
 * **`register` takes a React component.** That is the part that makes this
 * cheap: our plugin UI already runs in the renderer with React available, so a
 * dsh component can be rendered as-is instead of reimplemented. The cost is
 * that its styling assumes dsh's CSS, which is why unknown slots are refused
 * rather than mounted somewhere they would look broken.
 */

/** A React component as dsh plugin code hands it over. */
export type DshComponent = (props: { t?: (key: string) => string }) => unknown;

/** What `ctx.slots.register` accepts. */
interface DshSlotRegistration {
  name?: string;
  id?: string;
  key?: string;
  order?: number;
  locale?: string;
  /** Sidebar/list entries show this; a function so it can follow the locale. */
  label?: () => string;
}

/**
 * dsh slot names we can honour, and where they land.
 *
 * Deliberately a short allowlist. `main` and `settings.section` are the two
 * common ones with no workbench equivalent — mounting them anywhere else would
 * produce a panel that is reachable but wrong, which is worse than a honest
 * "not supported".
 */
export const DSH_SLOT_MAP: Record<string, string> = {
  // Ambient full-window decorations (aquariums, wallpapers). dsh keeps these on
  // screen permanently; our `overlay` slot is modal, so they get their own
  // always-mounted layer instead of being swallowed by a thing that only shows
  // while a dialog is open.
  "shell.overlay": "overlay.persistent",
  // List entries in the left sidebar; the closest thing to a panel list.
  "sidebar.panellist": "sidebar.primary",
  // Small widgets above the composer.
  "composer.actions": "composer.actions",
  // Status-bar contributions.
  "statusbar.right": "statusbar.right",
  "statusbar.left": "statusbar.left",
  // Right-hand inspector panels.
  "shell.sidebar": "right.panel",
  // A tab inside the right-hand pane. We have no per-tab registry, so it lands
  // as a panel section — visible, just not tabbed.
  "sidebar.right.pane.tab": "right.panel",
};

/** Slots dsh plugins ask for that we knowingly cannot place. */
export const DSH_UNSUPPORTED_SLOTS: Record<string, string> = {
  main: "主区域不开放给插件，避免打乱「点谁看谁」的导航",
  "settings.section": "设置页是内置的，没有插件自定义分区的入口",
  "chat.composer": "输入框属于核心交互，不允许插件替换",
  "conversation.composer": "输入框属于核心交互，不允许插件替换",
};

export interface DshSlotEntry {
  /** The dsh slot name it was registered for. */
  slot: string;
  /** Which of our slots it maps to, or undefined when unmapped. */
  target?: string;
  id?: string;
  order: number;
  label?: () => string;
  component: DshComponent;
}

export interface DshSlotsService {
  /** Ask to be told whenever the entry list changes. Returns an unsubscribe. */
  subscribe: (listener: () => void) => () => void;
  inject: (slot: string, callback: () => void) => () => void;
  register: (registration: DshSlotRegistration, component: DshComponent) => () => void;
  /** Everything registered so far, in `order` sequence. */
  list: () => DshSlotEntry[];
  /** Slot names a plugin asked for that have no workbench equivalent. */
  unsupported: () => string[];
  /** Runs every disposer; called when the plugin unmounts. */
  disposeAll: () => void;
}

/**
 * Builds the slots service.
 *
 * `onChange` fires whenever a registration lands or is removed, so the host can
 * repaint the slots that now have content. Without it a plugin would register
 * into a slot that is already on screen and stay invisible until something else
 * happened to trigger a render.
 */
export function createDshSlotsService(input: { onChange?: () => void } = {}): DshSlotsService {
  const entries: DshSlotEntry[] = [];
  const disposers: Array<() => void> = [];
  const listeners = new Set<() => void>();
  const unsupported = new Set<string>();
  let sequence = 0;

  /** Both the host callback and the subscribers, in one place. */
  const changed = () => {
    for (const listener of listeners) listener();
    input.onChange?.();
  };

  const slots: DshSlotsService = {
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    inject: (slot, callback) => {
      // Unknown slot: record it and skip the callback. Calling back would
      // register a component we have nowhere to put, and the plugin would
      // believe it succeeded.
      if (!(slot in DSH_SLOT_MAP)) {
        unsupported.add(slot);
        return () => {};
      }
      // Remember how many entries existed so the disposer can undo exactly the
      // registrations this callback made — no need to intercept `register`.
      const before = entries.length;
      const beforeIds = new Set(entries.map((entry) => entry.id));
      try {
        callback();
      } catch {
        // A throwing inject callback must not abort the plugin's apply.
      }
      const dispose = () => {
        for (let i = entries.length - 1; i >= 0; i -= 1) {
          const entry = entries[i]!;
          if (entries.length <= before) break;
          if (beforeIds.has(entry.id)) continue;
          entries.splice(i, 1);
        }
        changed();
      };
      disposers.push(dispose);
      return dispose;
    },

    register: (registration, component) => {
      const slot = registration.name ?? "";
      const target = DSH_SLOT_MAP[slot];
      if (!target) {
        if (slot) unsupported.add(slot);
        return () => {};
      }
      const entry: DshSlotEntry = {
        slot,
        target,
        id: registration.id ?? registration.key,
        // dsh uses lower numbers first; missing means "after the rest".
        order: typeof registration.order === "number" ? registration.order : 1000 + sequence,
        label: registration.label,
        component,
      };
      sequence += 1;
      entries.push(entry);
      entries.sort((a, b) => a.order - b.order);
      changed();
      const dispose = () => {
        const at = entries.indexOf(entry);
        if (at < 0) return;
        entries.splice(at, 1);
        changed();
      };
      disposers.push(dispose);
      return dispose;
    },

    list: () => entries.map((entry) => ({ ...entry })),

    unsupported: () => [...unsupported],

    disposeAll: () => {
      for (const dispose of disposers.splice(0)) dispose();
      entries.length = 0;
      changed();
    },
  };

  return slots;
}

/**
 * `ctx.sidebarRightTabs`: register a tab in the right-hand pane.
 *
 * Shape measured from the plugin that uses it:
 *
 *     sidebarRightTabs.register({ id, kind, title, ... })
 *
 * Structurally this is `slots.register` with the slot name implied, so it is
 * expressed on top of the same store rather than as a second registry — two
 * registries would mean two places to look when a tab does not appear.
 */
export function createDshRightTabsService(slots: DshSlotsService): Record<string, unknown> {
  return {
    register: (registration: DshSlotRegistration & { title?: unknown }, component?: DshComponent) => {
      const label =
        typeof registration.label === "function"
          ? registration.label
          : () => {
              const title = registration.title;
              // `title` is sometimes a plain string, sometimes a per-locale map.
              if (typeof title === "string") return title;
              if (title && typeof title === "object") {
                const map = title as Record<string, string>;
                return map["zh-CN"] ?? map.zh ?? map.en ?? registration.id ?? "";
              }
              return registration.id ?? "";
            };
      return slots.register(
        { name: "sidebar.right.pane.tab", id: registration.id, order: registration.order, label },
        component ?? (() => null),
      );
    },
  };
}

/**
 * One line for the compatibility report, in the same voice as the other
 * capability notes.
 */
export function summarizeDshSlots(slots: DshSlotsService): string {
  const registered = slots.list().length;
  const refused = slots.unsupported();
  if (registered === 0 && refused.length === 0) return "没有注册界面";
  const parts: string[] = [];
  if (registered > 0) parts.push(`${registered} 处界面已挂载`);
  if (refused.length > 0) parts.push(`无法挂载：${refused.join("、")}`);
  return parts.join("；");
}