/**
 * The `ctx.slots` service, backed by the official `@deepseek-ai/dsh-client-ui-slots`.
 *
 * Why a bridge instead of a reimplementation
 * ------------------------------------------
 * The first version of this file was a hand-written registry (250 lines). It
 * worked well enough to prove the concept, and it was missing things that
 * matter: entries were not ordered, an undeclared slot was silently accepted, a
 * duplicate id overwrote its neighbour, and there was no version counter for a
 * renderer to subscribe to.
 *
 * The official `SlotCore` (292 lines, zero runtime imports — measured) has all of
 * that, plus declaration tracking and cascade cleanup. So the registry here *is*
 * `SlotCore`; this file only translates between the shape a dsh plugin calls and
 * the shape SlotCore expects.
 *
 * The translation that matters
 * ----------------------------
 * SlotCore refuses to register into a slot nobody declared: "declaring is
 * claiming" — a parent entry's `children` table authorises a child key. A dsh
 * plugin calls `ctx.slots.inject("sidebar.panellist", cb)` and expects that to
 * work. So this bridge declares the slots it supports up front, at `root`, and
 * `inject` becomes a permission check against that set rather than a lifecycle
 * promise. That keeps the plugin-facing contract intact while the enforcement
 * stays in one place.
 */

import { SlotCore, resolveSlotLabel } from "@deepseek-ai/dsh-client-ui-slots";
import slotCatalog from "./dsh-slot-catalog.json" with { type: "json" };

/**
 * The kind of every dsh slot, taken from dsh's own slot catalog.
 *
 * Declaring `shell.overlay` as `single` meant the second plugin to register
 * there was rejected — two ambient overlays cannot coexist. The real kinds come
 * from `packages/extensions/cordis-client-runner/src/client/slot-catalog.ts`
 * (122 slots: 44 single, 49 list, 21 keyed, 3 hoc, 5 chain), exported here as
 * data so the bridge cannot drift from it by hand.
 */
const SLOT_KIND = new Map(
  (slotCatalog as Array<{ key: string; kind: string }>).map((entry) => [entry.key, entry.kind]),
);

/** SlotCore's own kinds; anything else in the catalog (`hoc`) cannot be hosted. */
type CoreKind = "single" | "list" | "keyed" | "chain";

function coreKindOf(slot: string): CoreKind | undefined {
  const kind = SLOT_KIND.get(slot);
  if (kind === "single" || kind === "list" || kind === "keyed" || kind === "chain") return kind;
  return undefined;
}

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
  label?: (() => string) | string;
  kind?: "single" | "keyed" | "list" | "chain";
}

/**
 * dsh slot names we can honour, and where they land.
 *
 * Deliberately a short allowlist. `main` and `settings.section` are the two
 * common ones with no workbench equivalent — mounting them anywhere else would
 * produce a panel that is reachable but wrong, which is worse than an honest
 * "not supported".
 */
export const DSH_SLOT_MAP: Record<string, string> = {
  // Ambient full-window decoration (aquariums, wallpapers). dsh keeps these on
  // screen permanently, so they get an always-mounted layer of their own.
  "shell.overlay": "overlay.persistent",
  // List entries in the left sidebar.
  "sidebar.panellist": "sidebar.primary",
  // Small widgets above the composer. dsh splits this into several list slots
  // around the input box; we have one row of actions, so additive entries all
  // land there rather than in the overlay fallback — which is where they used
  // to end up, showing an input-box button in the middle of the window.
  "composer.actions": "composer.actions",
  "conversation.input.left": "composer.actions",
  "conversation.input.right": "composer.actions",
  "conversation.input.overlay": "composer.actions",
  "conversation.input.dock": "composer.actions",
  "conversation.composer.dock": "composer.actions",
  // Status-bar contributions.
  "statusbar.right": "statusbar.right",
  "statusbar.left": "statusbar.left",
  // Right-hand inspector panels.
  "shell.sidebar": "right.panel",
  "sidebar.right.pane.tab": "right.panel",
  // Settings rows. Measured from real packages: dsh-client-ui-aqua puts a
  // theme picker row in settings.general.item and a config block in
  // settings.plugin.item. Both are additive lists, so they map cleanly onto
  // the settings panel's own sections.
  "settings.general.item": "settings.general",
  "settings.plugin.item": "settings.plugins",
};

/** Slots dsh plugins ask for that we knowingly cannot place. */
export const DSH_UNSUPPORTED_SLOTS: Record<string, string> = {
  main: "主区域不开放给插件，避免打乱「谁看点」的导航",
  "settings.section": "设置页的分区是内置的；用 settings.general.item 挂行而不是新建分区",
  "chat.composer": "输入框属于核心交互，不允许插件替换",
  "conversation.composer": "输入框属于核心交互，不允许插件替换",
};

export interface DshSlotEntry {
  /** The dsh slot name it was registered for. */
  slot: string;
  /** Which of our slots it maps to. */
  target: string;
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
 * Translates `own/child` dsh keys into SlotCore's flat namespace.
 *
 * SlotCore keys slots by the name a parent declares. Two different owners can
 * therefore not declare the same child name — which is fine here because the
 * bridge owns the single declaration set.
 */
function coreKey(slot: string): string {
  return slot;
}

/**
 * Builds the slots service on top of SlotCore.
 *
 * `onChange` fires whenever the registry version moves, so the host can repaint.
 * Every supported slot is declared once, at construction, in `root`'s children
 * table; a plugin can then register freely without knowing about declarations.
 */
export function createDshSlotsService(input: { onChange?: () => void } = {}): DshSlotsService {
  const listeners = new Set<() => void>();
  const unsupported = new Set<string>();
  const disposeRoots: Array<() => void> = [];

  const changed = () => {
    for (const listener of listeners) listener();
    input.onChange?.();
  };

  const core = new SlotCore();
  // SlotCore's mutation listener is how a renderer learns the table moved; the
  // version counter is what it reads.
  core.onMutate?.(changed);

  // Declare every slot we can host, once. `root` is SlotCore's own a-priori
  // declaration, so the bridge registers a single no-op entry there carrying the
  // whole children table.
  const children: Record<string, { kind: CoreKind }> = {};
  for (const slot of Object.keys(DSH_SLOT_MAP)) {
    const kind = coreKindOf(slot) ?? "list";
    children[coreKey(slot)] = { kind };
  }
  disposeRoots.push(
    core.register({ name: "root", children } as never, (() => null) as never),
  );

  const service: DshSlotsService = {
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
      // Collect the disposers this callback produces. Keying off "what existed
      // before" cannot work: SlotCore's stored entries do not carry their
      // disposer, so the entries were never removed and the slot kept growing.
      const created: Array<() => void> = [];
      const previousRegister = service.register;
      service.register = (registration, component) => {
        const dispose = previousRegister(registration, component);
        created.push(dispose);
        return dispose;
      };
      try {
        callback();
      } catch {
        // A throwing inject callback must not abort the plugin's apply.
      } finally {
        service.register = previousRegister;
      }
      return () => {
        for (const dispose of created.splice(0)) dispose();
        changed();
      };
    },

    register: (registration, component) => {
      const slot = registration.name ?? "";
      const target = DSH_SLOT_MAP[slot];
      if (!target) {
        if (slot) unsupported.add(slot);
        return () => {};
      }
      // The kind decides which identifier is required: a keyed slot routes by
      // `key`, a list slot by `id`, and passing the wrong one is a load-time
      // error in SlotCore rather than a silent no-op.
      const kind = coreKindOf(slot) ?? "list";
      const options: Record<string, unknown> = {
        name: coreKey(slot),
        order: typeof registration.order === "number" ? registration.order : undefined,
        label: registration.label,
      };
      if (kind === "keyed") options.key = registration.key ?? registration.id;
      else if (kind === "list") options.id = registration.id ?? registration.key;
      try {
        const dispose = core.register(options as never, component as never);
        changed();
        return () => {
          dispose();
          changed();
        };
      } catch (error) {
        // A rejected registration is a plugin bug, not a host failure: report it
        // through the trace rather than taking the slot down.
        unsupported.add(`${slot} (${error instanceof Error ? error.message.slice(0, 60) : "register failed"})`);
        return () => {};
      }
    },

    list: () => {
      const out: DshSlotEntry[] = [];
      for (const [slot, target] of Object.entries(DSH_SLOT_MAP)) {
        for (const row of core.entries(coreKey(slot))) {
          const stored = row.options as { id?: string; key?: string; order?: number; label?: unknown };
          if (stored.order === undefined && stored.id === undefined && stored.key === undefined) continue;
          out.push({
            slot,
            target,
            id: stored.id ?? stored.key,
            order: typeof stored.order === "number" ? stored.order : 1000,
            label:
              typeof stored.label === "function" || typeof stored.label === "string"
                ? () => String(resolveSlotLabel(stored.label as string | (() => string)))
                : undefined,
            component: row.component as DshComponent,
          });
        }
      }
      return out.sort((a, b) => a.order - b.order);
    },

    unsupported: () => [...unsupported],

    disposeAll: () => {
      for (const dispose of disposeRoots.splice(0)) dispose();
      changed();
    },
  };

  return service;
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

/**
 * `ctx.sidebarRightTabs`: declare a *tab type* in the right-hand pane.
 *
 * Not the same thing as a pane's contents, and conflating them broke a real
 * plugin. `dsh-plan-note` does both, in two separate effects:
 *
 *     sidebarRightTabs.register({ id: "plan-note", kind: "plan-note", title })
 *     slots.register({ name: "sidebar.right.pane.tab", key: "plan-note" }, Pane)
 *
 * Pushing the first one through the keyed slot table gave it the same key as the
 * second, and the second was rejected as a duplicate. A tab *type* is a
 * declaration; the pane is the contribution. They live in separate ledgers.
 */
export interface DshRightTabType {
  id: string;
  kind: string;
  title: string;
}

export interface DshRightTabsService {
  /** Declared tab types, in registration order. */
  list: () => DshRightTabType[];
  subscribe: (listener: () => void) => () => void;
  register: (registration: Record<string, unknown>, component?: unknown) => () => void;
  /** Drops every declaration; the host calls this on unmount. */
  reset: () => void;
}

export function createDshRightTabsService(): DshRightTabsService {
  const tabs = new Map<string, DshRightTabType>();
  const notify = () => {
    for (const listener of tabListeners) listener();
  };
  const tabListeners = new Set<() => void>();

  const resolveTitle = (registration: Record<string, unknown>): (() => string) => {
    const title = registration.title ?? registration.label;
    if (typeof title === "function") return () => String((title as () => unknown)());
    if (typeof title === "string") return () => title;
    if (title && typeof title === "object") {
      const map = title as Record<string, string>;
      return () => map["zh-CN"] ?? map.zh ?? map.en ?? String(registration.id ?? "");
    }
    return () => String(registration.id ?? "");
  };

  return {
    list: () => [...tabs.values()],
    subscribe: (listener: () => void) => {
      tabListeners.add(listener);
      return () => {
        tabListeners.delete(listener);
      };
    },
    register: (registration: Record<string, unknown> = {}, _component?: unknown) => {
      const id = typeof registration.id === "string" ? registration.id : "";
      if (!id) return () => {};
      const kind = typeof registration.kind === "string" ? registration.kind : id;
      tabs.set(id, { id, kind, title: resolveTitle(registration)() });
      notify();
      return () => {
        tabs.delete(id);
        notify();
      };
    },
    reset: () => {
      tabs.clear();
      tabListeners.clear();
    },
  };
}
