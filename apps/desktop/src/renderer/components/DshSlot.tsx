/**
 * Renders components that dsh plugins registered through `ctx.slots`.
 *
 * The workbench already has a slot mechanism of its own: a plugin declares
 * `contributes.ui[].slot` in its manifest and the host mounts its `mount(root)`
 * entry. dsh plugins do not have a manifest — they hand a React component to
 * `ctx.slots.register(...)` at runtime. Those are two different shapes, so this
 * is a second path into the same slot rather than a rewrite of the first.
 *
 * What this does **not** do: give the dsh component dsh's CSS. The component will
 * carry its own class names and expect `--dsw-*` tokens and the dsh layout it was
 * written against. The theme bridge maps `--dsw-alias-*` onto our tokens, so
 * colours land; spacing and structure do not. That is a real limitation and is
 * why unsupported slots are refused rather than approximated.
 */

import { Component, type ErrorInfo, type ReactNode, useEffect, useState } from "react";
import type { DshSlotEntry, DshSlotsService } from "@wanderpilot/plugin-api";

/**
 * Catches a throwing dsh component so one broken plugin cannot blank the slot.
 *
 * Function components from a third-party bundle are the least predictable code
 * we run; without a boundary a single `undefined.map` takes out the whole
 * sidebar.
 */
class DshBoundary extends Component<
  { children: ReactNode; plugin: string },
  { error?: string }
> {
  state: { error?: string } = {};

  static getDerivedStateFromError(error: unknown) {
    return { error: error instanceof Error ? error.message : String(error) };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.warn(`[dsh] ${this.props.plugin} 渲染失败:`, error.message, info.componentStack);
  }

  render() {
    if (this.state.error) {
      return (
        <div className="dsh-slot-error" role="status">
          {this.props.plugin} 无法渲染：{this.state.error}
        </div>
      );
    }
    return this.props.children;
  }
}

/** One registered dsh component, mounted as a React element. */
export function DshSlotMount({
  entry,
  pluginId,
  translate,
}: {
  entry: DshSlotEntry;
  pluginId: string;
  translate: (key: string) => string;
}) {
  const Component = entry.component as unknown as (props: {
    t?: (key: string) => string;
  }) => ReactNode;
  return (
    <DshBoundary plugin={pluginId}>
      <div className="dsh-slot-item" data-dsh-slot={entry.slot} data-dsh-id={entry.id ?? ""}>
        <Component t={translate} />
      </div>
    </DshBoundary>
  );
}

/**
 * Subscribes to a dsh slots service and re-renders when it changes.
 *
 * Registrations happen during the plugin's `apply`, which can land after the
 * slot already painted — without a subscription the component would only appear
 * on some unrelated re-render.
 */
export function useDshSlots(
  service: DshSlotsService | undefined,
  target: string,
): DshSlotEntry[] {
  const [entries, setEntries] = useState<DshSlotEntry[]>([]);

  useEffect(() => {
    if (!service) {
      setEntries([]);
      return;
    }
    const sync = () => setEntries(service.list().filter((entry) => entry.target === target));
    sync();
    // Registrations land during the plugin's `apply`, which can finish after this
    // slot already painted. Subscribing is what makes those appear; without it
    // the component would wait for an unrelated re-render.
    return service.subscribe(sync);
  }, [service, target]);

  return entries;
}

/**
 * A slot plus everything dsh plugins registered into it.
 *
 * Kept next to `Slot` rather than inside it so the existing static-contribution
 * path stays unchanged — dsh support is additive, and a regression here must not
 * be able to affect plugins that never touched dsh.
 */
export function DshSlotLayer({
  service,
  target,
  pluginId,
  translate,
}: {
  service: DshSlotsService | undefined;
  target: string;
  pluginId: string;
  translate: (key: string) => string;
}) {
  const entries = useDshSlots(service, target);
  if (entries.length === 0) return null;
  return (
    <>
      {entries.map((entry) => (
        <DshSlotMount
          key={`${entry.slot}:${entry.id ?? entry.order}`}
          entry={entry}
          pluginId={pluginId}
          translate={translate}
        />
      ))}
    </>
  );
}