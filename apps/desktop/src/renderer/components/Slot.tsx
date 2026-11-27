import { useEffect, useRef, useState } from "react";
import { ListChecks, ListTree, Maximize2, Minimize2, X } from "lucide-react";
import type { PluginSnapshot } from "@wanderpilot/plugin-api";
import type { PluginRuntime } from "../plugin-runtime";
import { useT } from "../i18n";
import { pluginModuleUrl } from "../plugin-url";

interface SlotContribution {
  plugin: PluginSnapshot;
  contribution: {
    id: string;
    slot: string;
    title?: string;
    entry: string;
    order: number;
  };
}

export function slotContributions(
  plugins: PluginSnapshot[],
  slot: string,
): SlotContribution[] {
  return plugins
    .filter(
      (plugin) =>
        (plugin.status === "active" || plugin.status === "inactive") && plugin.enabled,
    )
    .flatMap((plugin) =>
      plugin.contributions.ui
        .filter((contribution) => contribution.slot === slot)
        .map((contribution) => ({ plugin, contribution })),
    )
    .sort((a, b) => a.contribution.order - b.contribution.order);
}

export function PluginMount({
  plugin,
  contribution,
  runtime,
}: SlotContribution & { runtime: PluginRuntime }) {
  const host = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string>();

  useEffect(() => {
    const element = host.current;
    if (!element) return;
    let disposed = false;
    let cleanup: (() => void) | undefined;
    element.innerHTML = "";
    setError(undefined);

    const url = pluginModuleUrl(plugin, contribution.entry);

    (async () => {
      try {
        const module = (await import(/* @vite-ignore */ url)) as {
          mount?: (root: HTMLElement, api: unknown) => void | (() => void);
        };
        if (disposed) return;
        if (typeof module.mount !== "function") {
          throw new Error("entry does not export mount(root, api)");
        }
        const result = module.mount(element, runtime.apiFor(plugin, contribution));
        if (typeof result === "function") cleanup = result;
      } catch (cause) {
        if (disposed) return;
        console.error(`[plugin:${plugin.id}] failed to mount ${contribution.id}`, cause);
        const message = cause instanceof Error ? cause.message : String(cause);
        setError(message);
        // A failed mount is reported, not counted: reloading while fixing a file
        // is a mount attempt too, and three of those used to disable the plugin
        // mid-edit (which also removed its panel tab).
        runtime.reportError(plugin.id, message, "mount");
      }
    })();

    return () => {
      disposed = true;
      try {
        cleanup?.();
      } catch (cause) {
        console.error(`[plugin:${plugin.id}] unmount failed`, cause);
      }
      element.innerHTML = "";
    };
    // `plugin.revision` is what makes a reload take effect: it is part of the module
    // URL (`.../r<revision>/...`), so without it in the dependency list the effect
    // never re-runs on reload and the panel keeps its old module — including an old
    // failed import. The key on line ~123 changes, but that remounts the element
    // while this closure still holds the previous `plugin`.
  }, [
    plugin.id,
    plugin.version,
    plugin.revision,
    plugin.dir,
    contribution.id,
    contribution.entry,
    runtime,
  ]);

  return (
    <div className="plugin-mount" data-plugin={plugin.id} data-contribution={contribution.id}>
      <div ref={host} className="plugin-host" />
      {error ? (
        <div className="plugin-fallback" data-testid="plugin-mount-error">
          <span className="plugin-fallback-title">
            {plugin.name} · {contribution.title ?? contribution.id} unavailable
          </span>
          {/* The message itself, not just a tooltip. The failure that prompted
              this was an import error naming a missing export; the author could
              only reach it by noticing the dashed box and hovering it. */}
          <code className="plugin-fallback-detail">{error}</code>
        </div>
      ) : null}
    </div>
  );
}

export function Slot({
  name,
  plugins,
  runtime,
  className = "",
}: {
  name: string;
  plugins: PluginSnapshot[];
  runtime: PluginRuntime;
  className?: string;
}) {
  const contributions = slotContributions(plugins, name);
  return (
    <div className={`slot slot-${name.replace(".", "-")} ${className}`} data-slot={name}>
      {contributions.map(({ plugin, contribution }) => (
        <PluginMount
          // The revision is part of the key so a reload remounts the plugin
          // instead of reusing the instance. Reusing it kept the same effect
          // closure alive, so the module was never re-imported and the edit
          // never appeared — the reload looked like it did nothing.
          key={`${plugin.id}:${contribution.id}:${plugin.revision ?? 0}`}
          plugin={plugin}
          contribution={contribution}
          runtime={runtime}
        />
      ))}
    </div>
  );
}

/**
 * Floating dock in the top-right of the conversation.
 *
 * It is a host shell: every `chat.floating` contribution supplies one section,
 * so a task plan, a changes summary or a context list can share the surface.
 * The dock itself has no opinion about what is inside — a contribution that
 * wants to be seen asks for it with `workbench:floating-open`, which is how a
 * freshly created plan gets shown without the user hunting for a button.
 */
export function FloatingDock({
  plugins,
  runtime,
  title,
  subtitle,
  planTitle,
  planActive = false,
}: {
  plugins: PluginSnapshot[];
  runtime: PluginRuntime;
  title: string;
  subtitle: string;
  /** Shown under the plan heading: the workspace the plan applies to. */
  planTitle?: string;
  /** The session has a plan with at least one live step right now. */
  planActive?: boolean;
}) {
  const t = useT();
  const contributions = slotContributions(plugins, "chat.floating");
  const [open, setOpen] = useState(false);
  const [hasContent, setHasContent] = useState(false);
  /**
   * The panel only mounts while it is open, so a contribution inside it cannot
   * announce its own arrival — nothing is running to announce it. The host
   * watches the transcript instead and opens the moment a plan appears.
   */
  useEffect(() => {
    if (planActive) {
      setHasContent(true);
      setOpen(true);
      return;
    }
    // A session with no plan must not inherit the previous session's open
    // panel. Collapsing here rather than on session change keeps the toggle
    // working for the overview, which has no plan of its own.
    setHasContent(false);
    setOpen(false);
  }, [planActive]);

  useEffect(() => {
    const requestOpen = () => {
      setHasContent(true);
      setOpen(true);
    };
    window.addEventListener("workbench:floating-open", requestOpen);
    return () => window.removeEventListener("workbench:floating-open", requestOpen);
  }, []);

  if (contributions.length === 0) return null;

  const label = hasContent ? t("app.togglePlan") : t("app.toggleOverview");

  return (
    <div className="floating-dock" data-testid="floating-dock">
      <button
        type="button"
        className={`floating-toggle${open ? " active" : ""}${hasContent ? " has-content" : ""}`}
        title={label}
        aria-label={label}
        aria-expanded={open}
        data-testid="floating-toggle"
        data-has-content={hasContent ? "true" : "false"}
        onClick={() => setOpen((value) => !value)}
      >
        {hasContent ? <ListChecks size={15} /> : <ListTree size={15} />}
      </button>
      {open ? (
        <section className="floating-panel" data-testid="floating-panel">
          <header className="floating-head">
            <div className="floating-headings">
              <span className="floating-title">
                {hasContent ? t("app.floatingPlanTitle") : title}
              </span>
              {/* Under "Task plan" the useful context is what the plan touches,
                  not the prompt that happened to open the session. */}
              <span className="floating-subtitle">
                {hasContent ? (planTitle ?? subtitle) : subtitle}
              </span>
            </div>
            <button
              type="button"
              className="floating-close"
              aria-label={t("app.closePlan")}
              onClick={() => setOpen(false)}
            >
              <X size={14} />
            </button>
          </header>
          <div className="floating-body">
            <Slot name="chat.floating" plugins={plugins} runtime={runtime} />
          </div>
        </section>
      ) : null}
    </div>
  );
}

/**
 * Right-hand panel dock. Every active `right.panel` contribution gets a tab;
 * panels stay mounted behind `hidden` so previews, scroll positions and
 * in-progress work survive a tab switch. A single contribution renders
 * without a tab strip, which keeps the one-panel layout unchanged.
 */
export function PanelDock({
  plugins,
  runtime,
  active,
  onSelect,
  expanded = false,
  onToggleExpanded,
}: {
  plugins: PluginSnapshot[];
  runtime: PluginRuntime;
  active?: string;
  onSelect?: (key: string) => void;
  expanded?: boolean;
  onToggleExpanded?: () => void;
}) {
  const t = useT();
  const tabsRef = useRef<HTMLDivElement>(null);
  const [tabOverflow, setTabOverflow] = useState(false);
  const contributions = slotContributions(plugins, "right.panel");
  const keyOf = (entry: SlotContribution) => `${entry.plugin.id}:${entry.contribution.id}`;
  const [fallback, setFallback] = useState<string>();
  const selected = active ?? fallback;
  const current =
    contributions.find((entry) => keyOf(entry) === selected) ?? contributions[0];
  const choose = (key: string) => {
    setFallback(key);
    onSelect?.(key);
  };

  useEffect(() => {
    const focus = (event: Event) => {
      const detail = (event as CustomEvent<{ panel?: string }>).detail;
      if (!detail?.panel) return;
      const match = contributions.find((entry) => entry.contribution.id === detail.panel);
      if (match) choose(keyOf(match));
    };
    window.addEventListener("workbench:panel-focus", focus);
    return () => window.removeEventListener("workbench:panel-focus", focus);
  }, [plugins]);

  useEffect(() => {
    const tab = tabsRef.current?.querySelector<HTMLElement>('[aria-selected="true"]');
    tab?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [current?.plugin.id, current?.contribution.id]);

  useEffect(() => {
    const strip = tabsRef.current;
    if (!strip) return;
    const sync = () =>
      setTabOverflow(strip.scrollWidth - strip.clientWidth - strip.scrollLeft > 1);
    sync();
    strip.addEventListener("scroll", sync, { passive: true });
    const observer = new ResizeObserver(sync);
    observer.observe(strip);
    return () => {
      strip.removeEventListener("scroll", sync);
      observer.disconnect();
    };
  }, [plugins]);

  if (!current) return null;

  return (
    <div className="panel-dock">
      {contributions.length > 1 || onToggleExpanded ? (
        <div className="panel-bar">
          <div
            ref={tabsRef}
            className="panel-tabs"
            data-overflow={tabOverflow || undefined}
            role="tablist"
            aria-label={t("app.workspacePanels")}
          >
            {contributions.map((entry) => {
              const key = keyOf(entry);
              return (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={key === keyOf(current)}
                  className={`panel-tab${key === keyOf(current) ? " active" : ""}`}
                  data-panel={entry.contribution.id}
                  onClick={() => choose(key)}
                >
                  {entry.contribution.title ?? entry.plugin.name}
                </button>
              );
            })}
          </div>
          {onToggleExpanded ? (
            <button
              type="button"
              className="panel-expand"
              data-testid="panel-expand"
              aria-pressed={expanded}
              title={expanded ? t("app.panelCollapse") : t("app.panelExpand")}
              aria-label={expanded ? t("app.panelCollapse") : t("app.panelExpand")}
              onClick={onToggleExpanded}
            >
              {expanded ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
            </button>
          ) : null}
        </div>
      ) : null}
      <div className="panel-stack">
        {contributions.map((entry) => (
          <div
            // Same reason as the slot key above: without the revision a reload
            // keeps the instance and the module is never re-imported.
            key={`${keyOf(entry)}:${entry.plugin.revision ?? 0}`}
            className="panel-pane"
            hidden={keyOf(entry) !== keyOf(current)}
            data-panel-pane={entry.contribution.id}
          >
            <PluginMount
              plugin={entry.plugin}
              contribution={entry.contribution}
              runtime={runtime}
            />
          </div>
        ))}
      </div>
    </div>
  );
}
