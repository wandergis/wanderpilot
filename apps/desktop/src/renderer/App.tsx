import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, PointerEvent as ReactPointerEvent } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Info,
  MessageSquare,
  Minimize2,
  PanelLeft,
  PanelRight,
} from "lucide-react";
import { isMoved, offsetFromDrag, type DragOffset } from "./drag-sheet";
import { createTranslator, resolveLocale, themeToCssVars } from "@wanderpilot/plugin-api";
import type {
  ChatItem,
  LocalePreference,
  PluginPanelRequest,
  Translator,
  WorkbenchSnapshot,
} from "@wanderpilot/plugin-api";
import type { EngineDialogRequest } from "@wanderpilot/pi-bridge";
import { applyUiEvent } from "@wanderpilot/pi-bridge/events";
import type { BootstrapPayload, UiPromptRequest, WorkbenchEvent } from "../shared/ipc";
import { invoke } from "./bridge";
import { Composer } from "./components/Composer";
import { ExtensionDialogCard } from "./components/ExtensionDialogCard";
import { PluginPromptCard } from "./components/PluginPromptCard";
import { MessageStream } from "./components/MessageStream";
import { TranscriptDrawer, type TranscriptView } from "./components/TranscriptDrawer";
import { FloatingDock, PanelDock, PluginMount, Slot, slotContributions } from "./components/Slot";
import { PluginRuntime } from "./plugin-runtime";

import {
  DEFAULT_INSPECTOR_WIDTH,
  DEFAULT_SIDEBAR_WIDTH,
  ISLAND_CHROME_WIDTH,
  RAIL_WIDTH,
  clampInspectorWidth,
  clampSidebarWidth,
  fitPanelWidths,
  nextAutoPanels,
  type AutoPanelState,
} from "./layout";
import { shouldAbortTurn } from "./abort-keys";
import { I18nProvider } from "./i18n";
import { installTooltips } from "./tooltip";

/** Escape inside a field is a local action (cancel edit/composition), never a page close. */
function isEditableTarget(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    target.closest("input, textarea, select, [contenteditable='true']") !== null
  );
}

/** Overlays that occupy the workspace as a page instead of a modal dialog. */
const PAGE_OVERLAYS = new Set([
  "settings",
  "customize",
  "providers",
  "memory",
  "plugins",
  "skills",
  "mcp",
  "extensions",
  "automations",
  // Usage is a full page, not a dialog: the tables and chart need the width.
  "usage",
]);

interface Toast {
  id: number;
  message: string;
  tone: "info" | "success" | "warning" | "error";
  actions?: Array<{ label: string; command: string; args?: string }>;
}

interface PluginProgressCard {
  id: string;
  title?: string;
  message?: string;
  percent?: number;
  cancellable?: boolean;
}

function matchesKeybinding(binding: string, event: KeyboardEvent): boolean {
  const parts = binding.split("+").map((part) => part.trim());
  const key = parts.pop()?.toLowerCase();
  const expectShift = parts.some((part) => part.toLowerCase() === "shift");
  const expectAlt = parts.some((part) => part.toLowerCase() === "alt");
  const expectMod = parts.some((part) => part.toLowerCase() === "mod");
  if (expectAlt !== event.altKey || expectShift !== event.shiftKey) return false;
  if (expectMod !== (event.metaKey || event.ctrlKey)) return false;
  const pressed = event.key === " " ? "space" : event.key.toLowerCase();
  return pressed === key;
}

function BrandMark() {
  // Same mark as the app icon: a tile with the prompt caret cut out of it. The glyph is a hole rather
  // than a stroke so it takes the surrounding colour on both themes without a second value.
  return (
    <svg className="brand-mark" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
      <mask id="brand-caret">
        <rect x="0" y="0" width="24" height="24" fill="white" />
        <path
          d="M9.4 7.2L15.4 12L9.4 16.8"
          fill="none"
          stroke="black"
          strokeWidth="2.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </mask>
      <rect
        x="2"
        y="2"
        width="20"
        height="20"
        rx="6"
        fill="currentColor"
        mask="url(#brand-caret)"
      />
    </svg>
  );
}

export function App() {
  const [snapshot, setSnapshot] = useState<WorkbenchSnapshot>();
  const [transcript, setTranscript] = useState<ChatItem[]>([]);
  const [overlayId, setOverlayId] = useState<string>();
  const [overlaySection, setOverlaySection] = useState<string>();
  const [findOpen, setFindOpen] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [pluginProgress, setPluginProgress] = useState<PluginProgressCard[]>([]);
  const [bootError, setBootError] = useState<string>();
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [dialogs, setDialogs] = useState<Record<string, EngineDialogRequest>>({});
  const [hostPrompt, setHostPrompt] = useState<UiPromptRequest>();
  const [pluginPanel, setPluginPanel] = useState<{
    pluginId: string;
    panel: PluginPanelRequest;
  }>();
  const [transcriptView, setTranscriptView] = useState<TranscriptView>();
  const [prefsLoaded, setPrefsLoaded] = useState(false);
  const [localePref, setLocalePref] = useState<LocalePreference>("en");
  const locale = useMemo(
    () => resolveLocale(localePref, navigator.language),
    [localePref],
  );
  const t = useMemo(() => createTranslator(locale), [locale]);
  const draftsRef = useRef<Record<string, string>>({});
  const draftTimer = useRef<number | undefined>(undefined);
  const sessionRef = useRef<string | undefined>(undefined);
  const toastId = useRef(0);
  const [inspectorWidth, setInspectorWidth] = useState(DEFAULT_INSPECTOR_WIDTH);
  const [sidebarWidth, setSidebarWidth] = useState(DEFAULT_SIDEBAR_WIDTH);
  const [inspectorExpanded, setInspectorExpanded] = useState(false);
  const [chatSheetOpen, setChatSheetOpen] = useState(false);
  // Second fold, outside the first: with the inspector maximized the
  // conversation is a bottom sheet, and this collapses that sheet all the way
  // to a corner button so the panel can be seen in full.
  const [chatSheetMinimized, setChatSheetMinimized] = useState(false);
  // How far the user has dragged the floating sheet from its resting place.
  // Applied as a transform offset so a window resize keeps it anchored.
  const [chatSheetOffset, setChatSheetOffset] = useState<DragOffset>({ dx: 0, dy: 0 });
  const chatSheetRef = useRef<HTMLElement | null>(null);
  // Drag bookkeeping lives in a ref: the pointermove handler must not be
  // re-created on every pixel of movement.
  /** Set when the last interaction was a drag or a reset, so the click it also
   * produced does not toggle the sheet. */
  const sheetSuppressClick = useRef(false);
  const sheetDrag = useRef<{
    startX: number;
    startY: number;
    origin: DragOffset;
    bounds: Parameters<typeof offsetFromDrag>[0]["bounds"];
    moved: boolean;
  } | null>(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [railVisible, setRailVisible] = useState(true);
  const [sidebarVisible, setSidebarVisible] = useState(true);
  const [inspectorVisible, setInspectorVisible] = useState(true);
  // Mount the dock on first reveal, then keep it mounted while hidden so
  // previews and browser guests survive layout toggles.
  const [inspectorMounted, setInspectorMounted] = useState(false);

  /**
   * Starts a drag of the floating sheet.
   *
   * The handle is a button that toggles the sheet, so a press is not yet a drag:
   * the first few pixels decide. Below the threshold the click still lands;
   * beyond it the sheet moves and the click is suppressed.
   */
  const startSheetDrag = (event: ReactPointerEvent<HTMLElement>) => {
    if (!inspectorExpanded || chatSheetMinimized) return;
    if (event.button !== 0) return;
    const sheet = chatSheetRef.current;
    if (!sheet) return;
    const rect = sheet.getBoundingClientRect();
    sheetDrag.current = {
      startX: event.clientX,
      startY: event.clientY,
      // The rect already includes the current offset; subtracting it recovers
      // the resting position the clamp math expects.
      origin: chatSheetOffset,
      bounds: {
        width: rect.width,
        height: rect.height,
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
        baseLeft: rect.left - chatSheetOffset.dx,
        baseTop: rect.top - chatSheetOffset.dy,
      },
      moved: false,
    };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };

  const moveSheetDrag = (event: ReactPointerEvent<HTMLElement>) => {
    const drag = sheetDrag.current;
    if (!drag) return;
    const next = offsetFromDrag({
      startX: drag.startX,
      startY: drag.startY,
      currentX: event.clientX,
      currentY: event.clientY,
      origin: drag.origin,
      bounds: drag.bounds,
    });
    if (!drag.moved && !isMoved({ dx: next.dx - drag.origin.dx, dy: next.dy - drag.origin.dy })) {
      return;
    }
    drag.moved = true;
    setChatSheetOffset(next);
  };

  const endSheetDrag = (event: ReactPointerEvent<HTMLElement>) => {
    const drag = sheetDrag.current;
    sheetDrag.current = null;
    event.currentTarget.releasePointerCapture?.(event.pointerId);
    // A drag must not also fire the toggle. React's click still arrives after
    // pointerup, so it is suppressed here rather than fought at the call site.
    if (drag?.moved) {
      event.preventDefault();
      event.stopPropagation();
      sheetSuppressClick.current = true;
      // The click lands after this handler, so the flag is cleared on the next
      // task rather than immediately.
      setTimeout(() => {
        sheetSuppressClick.current = false;
      }, 0);
    }
  };

  /**
   * Puts the sheet back where it started.
   *
   * Bound to the handle's context menu rather than double-click: the handle
   * already toggles on click, and a double-click therefore also expanded the
   * sheet, which moved its own anchor as the reset landed.
   */
  const resetSheetOffset = () => setChatSheetOffset({ dx: 0, dy: 0 });
  const [autoPanels, setAutoPanels] = useState<AutoPanelState>(() =>
    nextAutoPanels({ sidebar: false, inspector: false }, window.innerWidth),
  );
  const [statusbarVisible, setStatusbarVisible] = useState(true);
  const [islands, setIslands] = useState(false);
  const resizeStart = useRef<{ x: number; width: number } | null>(null);
  const sidebarResizeStart = useRef<{ x: number; width: number } | null>(null);
  const [panelKey, setPanelKey] = useState<string>();
  const saveLayout = useCallback(
    (layout: {
      sidebarWidth?: number;
      inspectorWidth?: number;
      panel?: string;
      sidebarCollapsed?: boolean;
    }) => {
      void invoke("settings:set", { layout }).catch(() => {});
    },
    [],
  );

  /**
   * Side panels fold automatically as the window narrows, but the user always
   * wins: a manual toggle clears the automatic flag for that panel.
   */
  useEffect(() => {
    const fit = () => {
      setAutoPanels((previous) => nextAutoPanels(previous, window.innerWidth));
      const fitted = fitPanelWidths({
        viewportWidth: window.innerWidth,
        railWidth: railVisible ? RAIL_WIDTH : 0,
        chromeWidth: islands && !inspectorExpanded ? ISLAND_CHROME_WIDTH : 0,
        sidebarWidth: sidebarVisible && !autoPanels.sidebar ? sidebarWidth : 0,
        inspectorWidth:
          inspectorVisible && !autoPanels.inspector ? inspectorWidth : 0,
      });
      if (
        sidebarVisible &&
        !autoPanels.sidebar &&
        fitted.sidebarWidth !== sidebarWidth
      ) {
        setSidebarWidth(fitted.sidebarWidth);
      }
      if (
        inspectorVisible &&
        !autoPanels.inspector &&
        fitted.inspectorWidth !== inspectorWidth
      ) {
        setInspectorWidth(fitted.inspectorWidth);
      }
    };
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [
    railVisible,
    sidebarVisible,
    inspectorVisible,
    autoPanels.sidebar,
    autoPanels.inspector,
    sidebarWidth,
    inspectorWidth,
    islands,
    inspectorExpanded,
  ]);

  // Maximizing a panel only makes sense while it is actually on screen.
  useEffect(() => {
    if (autoPanels.inspector) setInspectorExpanded(false);
  }, [autoPanels.inspector]);

  const toggleSidebar = useCallback(() => {
    const folded = sidebarCollapsed || autoPanels.sidebar;
    setAutoPanels((previous) => ({ ...previous, sidebar: false }));
    setSidebarCollapsed(!folded);
  }, [sidebarCollapsed, autoPanels.sidebar]);

  const toggleInspector = useCallback(() => {
    const shown = inspectorVisible && !autoPanels.inspector;
    setAutoPanels((previous) => ({ ...previous, inspector: false }));
    setInspectorVisible(!shown);
    if (shown) setInspectorExpanded(false);
  }, [inspectorVisible, autoPanels.inspector]);

  useEffect(() => {
    if (!prefsLoaded) return;
    saveLayout({ sidebarCollapsed });
  }, [prefsLoaded, saveLayout, sidebarCollapsed]);

  useEffect(() => {
    if (prefsLoaded && inspectorVisible && !autoPanels.inspector) {
      setInspectorMounted(true);
    }
  }, [prefsLoaded, inspectorVisible, autoPanels.inspector]);

  /** The rail's Conversations item toggles the sidebar like an activity bar. */
  useEffect(() => {
    const toggle = () => toggleSidebar();
    window.addEventListener("workbench:sidebar-toggle", toggle);
    return () => window.removeEventListener("workbench:sidebar-toggle", toggle);
  }, [toggleSidebar]);

  /** Plugin UI can open a runtime panel without a manifest `ui` contribution. */
  useEffect(() => {
    const onPanel = (event: Event) => {
      const detail = (
        event as CustomEvent<
          | { type: "open"; pluginId: string; panel: PluginPanelRequest }
          | { type: "close"; id: string }
        >
      ).detail;
      if (!detail) return;
      if (detail.type === "open") {
        setPluginPanel({ pluginId: detail.pluginId, panel: detail.panel });
        return;
      }
      setPluginPanel((current) =>
        current?.panel.id === detail.id ? undefined : current,
      );
    };
    window.addEventListener("workbench:panel", onPanel);
    return () => window.removeEventListener("workbench:panel", onPanel);
  }, []);

  useEffect(() => {
    if (!pluginPanel) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) return;
      if (isEditableTarget(event.target)) return;
      event.preventDefault();
      setPluginPanel(undefined);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pluginPanel]);

  /** Commands that need the sidebar (session search) expand it first. */
  useEffect(() => {
    const reveal = () => {
      setAutoPanels((previous) => ({ ...previous, sidebar: false }));
      setSidebarCollapsed(false);
    };
    window.addEventListener("workbench:sidebar-reveal", reveal);
    return () => window.removeEventListener("workbench:sidebar-reveal", reveal);
  }, []);

  useEffect(() => {
    window.dispatchEvent(
      new CustomEvent("workbench:sidebar-state", {
        detail: { collapsed: sidebarCollapsed || autoPanels.sidebar },
      }),
    );
  }, [sidebarCollapsed, autoPanels.sidebar]);

  /** Plugin UI opens a read-only conversation through this host event. */
  useEffect(() => {
    const open = (event: Event) => {
      const detail = (event as CustomEvent<TranscriptView>).detail;
      if (detail && Array.isArray(detail.items)) setTranscriptView(detail);
    };
    window.addEventListener("workbench:open-transcript", open);
    return () => window.removeEventListener("workbench:open-transcript", open);
  }, []);

  useEffect(() => installTooltips(), []);

  const pushToast = useCallback(
    (
      message: string,
      tone: Toast["tone"] = "info",
      actions?: Toast["actions"],
    ) => {
      const id = ++toastId.current;
      setToasts((current) => [...current, { id, message, tone, actions }].slice(-4));
      window.setTimeout(
        () => setToasts((current) => current.filter((toast) => toast.id !== id)),
        actions?.length ? 9000 : 4200,
      );
    },
    [],
  );

  /** Composer drafts are per session and flushed to settings on a short debounce. */
  const updateDraft = useCallback((sessionId: string, text: string) => {
    const next = { ...draftsRef.current };
    delete next[sessionId];
    if (text.length > 0) next[sessionId] = text;
    const keys = Object.keys(next);
    if (keys.length > 50) delete next[keys[0]];
    draftsRef.current = next;
    setDrafts(next);
    window.clearTimeout(draftTimer.current);
    draftTimer.current = window.setTimeout(() => {
      void invoke("settings:set", { drafts: draftsRef.current }).catch(() => {});
    }, 400);
  }, []);

  const [runtime] = useState(
    () =>
      new PluginRuntime({
        toast: pushToast,
        showOverlay: (id, section) => {
          setOverlayId(id);
          setOverlaySection(section);
        },
        closeOverlay: () => setOverlayId(undefined),
      }),
  );

  const refresh = useCallback(async () => {
    const next = await invoke<WorkbenchSnapshot>("snapshot");
    setSnapshot(next);
    runtime.setSnapshot(next);
  }, [runtime]);

  /**
   * Plugins that live outside the transcript (for example the floating plan
   * dock) need the latest tool state without asking the shell for it.
   */
  useEffect(() => {
    runtime.emit("chat", { sessionId: sessionRef.current, items: transcript });
  }, [runtime, transcript]);

  // Nothing used to catch an uncaught renderer error: it went to a console the
  // packaged app never shows, and the user saw a frozen UI with no explanation.
  // These land in the diagnostics log, which is the only place a bug report can
  // start from.
  useEffect(() => {
    const report = (message: string, detail?: string) => {
      void invoke("diagnostics:record", {
        level: "error",
        source: "renderer",
        message,
        detail,
      }).catch(() => {});
    };
    const onError = (event: ErrorEvent) => {
      report(event.message || "Uncaught error", event.error instanceof Error ? event.error.stack : undefined);
    };
    const onRejection = (event: PromiseRejectionEvent) => {
      const reason = event.reason;
      report(
        reason instanceof Error ? reason.message : String(reason),
        reason instanceof Error ? reason.stack : undefined,
      );
    };
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    return () => {
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
    };
  }, []);

  useEffect(() => {
    let active = true;
    const unsubscribe = window.workbenchBridge.onEvent((event: WorkbenchEvent) => {
      if (!active) return;
      switch (event.type) {
        case "snapshot":
          setSnapshot(event.snapshot);
          runtime.setSnapshot(event.snapshot);
          break;
        case "engine":
          if (event.background) {
            setSnapshot((current) => {
              if (!current) return current;
              const sessions = current.sessions.map((session) =>
                session.id === event.state.sessionId
                  ? { ...session, running: event.state.status === "running" }
                  : session,
              );
              const next = { ...current, sessions };
              runtime.setSnapshot(next);
              return next;
            });
            // Background turns still report progress so the sidebar can keep
            // their running dots alive; only the sessions plugin consumes this.
            runtime.emit("status", { ...event.state, background: true });
            break;
          }
          setSnapshot((current) => {
            if (!current) return current;
            const next = {
              ...current,
              activeSessionId: event.state.sessionId,
              activeModel: event.state.model,
              tools: event.state.tools,
              skills: event.state.skills,
              status: event.state.status,
              error: event.state.error,
            };
            runtime.setSnapshot(next);
            return next;
          });
          if (event.state.sessionId !== sessionRef.current) {
            sessionRef.current = event.state.sessionId;
            setTranscript(event.state.transcript);
            setDialogs({});
          }
          runtime.emit("status", event.state);
          break;
        case "attention":
          setSnapshot((current) => {
            if (!current) return current;
            const sessions = current.sessions.map((session) =>
              session.id === event.sessionId
                ? { ...session, attention: event.kind ?? undefined }
                : session,
            );
            const next = { ...current, sessions };
            runtime.setSnapshot(next);
            return next;
          });
          // The sessions plugin keeps its own project-grouped list; a DOM
          // broadcast reaches it without teaching the shell about every row.
          window.dispatchEvent(new CustomEvent("workbench:attention", { detail: event }));
          break;
        case "ui":
          if (event.sessionId && event.sessionId !== sessionRef.current) break;
          setTranscript((current) => applyUiEvent(current, event.event));
          break;
        case "sessions":
          setSnapshot((current) => {
            if (!current) return current;
            const next = { ...current, sessions: event.sessions };
            runtime.setSnapshot(next);
            return next;
          });
          runtime.emit("session", event.sessions);
          break;
        case "plugins":
          setSnapshot((current) => {
            if (!current) return current;
            const next = { ...current, plugins: event.plugins };
            runtime.setSnapshot(next);
            return next;
          });
          runtime.emit("plugins", event.plugins);
          break;
        case "commands":
          setSnapshot((current) =>
            current ? { ...current, commands: event.commands } : current,
          );
          break;
        case "theme":
          setSnapshot((current) => {
            if (!current) return current;
            const next = { ...current, theme: event.theme };
            runtime.setSnapshot(next);
            return next;
          });
          break;
        case "toast":
          pushToast(event.message, event.tone as Toast["tone"], event.actions);
          break;
        case "plugin-progress":
          setPluginProgress((current) => {
            if (event.close) return current.filter((card) => card.id !== event.id);
            const existing = current.find((card) => card.id === event.id);
            const card: PluginProgressCard = {
              id: event.id,
              title: event.title ?? existing?.title,
              message: event.message ?? existing?.message,
              percent: event.percent ?? existing?.percent,
              cancellable: event.cancellable ?? existing?.cancellable,
            };
            return existing
              ? current.map((entry) => (entry.id === event.id ? card : entry))
              : [...current, card];
          });
          break;
        case "overlay":
          setOverlayId(event.close ? undefined : event.id);
          setOverlaySection(event.close ? undefined : event.section);
          break;
        case "plugin-data":
          runtime.emit("plugin:data", { pluginId: event.pluginId, data: event.data });
          break;
        case "file":
          runtime.emit("file:opened", {
            path: event.path,
            action: event.action,
            line: event.line,
          });
          break;
        case "ui-event":
          window.dispatchEvent(new CustomEvent(event.name, { detail: event.payload }));
          break;
        case "ui-prompt":
          setHostPrompt(event.request);
          break;
        case "agent":
          runtime.emit("agent");
          break;
        case "extension-dialog":
          if (event.sessionId && event.sessionId !== sessionRef.current) break;
          setDialogs((current) => ({ ...current, [event.request.id]: event.request }));
          break;
        case "dialog-timeout":
          if (event.sessionId && event.sessionId !== sessionRef.current) break;
          // Say which way the run went. Continuing on the first option looks
          // exactly like a answered question otherwise, and stopping silently
          // looks like a crash.
          pushToast(
            event.answer
              ? t("chat.dialogTimeout.continued", { answer: event.answer })
              : t("chat.dialogTimeout.stopped"),
            "warning",
          );
          break;
        case "extension-dialog-resolved":
          if (event.sessionId && event.sessionId !== sessionRef.current) break;
          setDialogs((current) => {
            if (!(event.id in current)) return current;
            const next = { ...current };
            delete next[event.id];
            return next;
          });
          break;
        case "changes":
          runtime.emit("changes", event.changes);
          break;
        case "conflict":
          runtime.emit("conflict", event.conflict);
          break;
        case "terminal":
          runtime.emit("terminal", event);
          break;
        case "terminal-data":
        case "terminal-session":
          runtime.emit("terminal", event);
          break;
        case "settings":
          if (typeof event.settings.language === "string") {
            setLocalePref(event.settings.language as LocalePreference);
          }
          if (event.settings.layout && typeof event.settings.layout === "object") {
            const layout = event.settings.layout as {
              railVisible?: boolean;
              sidebarVisible?: boolean;
              inspectorVisible?: boolean;
              statusbarVisible?: boolean;
              islands?: boolean;
            };
            if (typeof layout.railVisible === "boolean") setRailVisible(layout.railVisible);
            if (typeof layout.sidebarVisible === "boolean") setSidebarVisible(layout.sidebarVisible);
            if (typeof layout.inspectorVisible === "boolean") {
              setInspectorVisible(layout.inspectorVisible);
            }
            if (typeof layout.statusbarVisible === "boolean") {
              setStatusbarVisible(layout.statusbarVisible);
            }
            if (typeof layout.islands === "boolean") setIslands(layout.islands);
          }
          // Settings that belong to the shell itself, not a plugin. The plug-in
          // runtime gets its own event below; these have to update this component's
          // snapshot, or a handler that reads it keeps seeing the old value.
          if (typeof event.settings.stopShortcut === "boolean") {
            const enabled = event.settings.stopShortcut;
            setSnapshot((current) => (current ? { ...current, stopShortcut: enabled } : current));
          }
          runtime.emit("settings", event.settings);
          break;
        case "workspace":
          setSnapshot((current) => {
            if (!current) return current;
            const next = {
              ...current,
              cwd: event.cwd,
              workspaceRecent: event.recent,
            };
            runtime.setSnapshot(next);
            return next;
          });
          runtime.emit("workspace", { cwd: event.cwd, recent: event.recent });
          break;
      }
    });

    invoke<BootstrapPayload>("bootstrap")
      .then((payload) => {
        if (!active) return;
        setSnapshot(payload.snapshot);
        runtime.setSnapshot(payload.snapshot);
        sessionRef.current = payload.snapshot.activeSessionId;
        setTranscript(payload.transcript);
        // Startup overlays (first-run guide) can fire before this window is
        // listening, so the bootstrap payload carries the pending one.
        if (payload.overlay) {
          setOverlayId(payload.overlay.id);
          setOverlaySection(payload.overlay.section);
        }
      })
      .catch((error: unknown) => {
        if (active) setBootError(error instanceof Error ? error.message : String(error));
      });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [runtime, pushToast, t]);

  useEffect(() => {
    if (!snapshot) return;
    const vars = themeToCssVars(snapshot.theme);
    const customFont = snapshot.uiFont?.trim();
    if (customFont) {
      // A full stack passes through; a family name gets CJK fallbacks appended.
      vars["--font-ui"] = /[,"']/.test(customFont)
        ? customFont
        : `"${customFont}", "PingFang SC", "Hiragino Sans GB", "Noto Sans CJK SC", sans-serif`;
    }
    for (const [name, value] of Object.entries(vars)) {
      document.documentElement.style.setProperty(name, value);
    }
    if (!customFont && !vars["--font-ui"]) {
      document.documentElement.style.removeProperty("--font-ui");
    }
    document.documentElement.dataset.appearance = snapshot.theme.appearance;
    document.documentElement.dataset.theme = snapshot.theme.id;
    document.documentElement.style.colorScheme = snapshot.theme.appearance;
    // Plugins read the palette straight from these custom properties (xterm is
    // the first one), so notify them only after the variables are on the root.
    runtime.emit("theme", snapshot.theme);
  }, [snapshot?.theme, snapshot?.uiFont]);

  useEffect(() => {
    const openFind = () => setFindOpen(true);
    window.addEventListener("workbench:find-transcript", openFind);
    return () => window.removeEventListener("workbench:find-transcript", openFind);
  }, []);

  useEffect(() => {
    runtime.setLocale(locale);
    document.documentElement.lang = locale;
    document.documentElement.dataset.locale = locale;
  }, [locale, runtime]);

  useEffect(() => {
    void invoke<Record<string, unknown>>("settings:get")
      .then((settings) => {
        const layout = (settings.layout ?? {}) as {
          sidebarWidth?: number;
          inspectorWidth?: number;
          panel?: string;
          sidebarCollapsed?: boolean;
          railVisible?: boolean;
          sidebarVisible?: boolean;
          inspectorVisible?: boolean;
          statusbarVisible?: boolean;
          islands?: boolean;
        };
        if (typeof layout.sidebarWidth === "number") {
          setSidebarWidth(clampSidebarWidth(layout.sidebarWidth, window.innerWidth));
        }
        if (typeof layout.inspectorWidth === "number") {
          setInspectorWidth(clampInspectorWidth(layout.inspectorWidth, window.innerWidth));
        }
        if (typeof layout.panel === "string") setPanelKey(layout.panel);
        if (typeof layout.sidebarCollapsed === "boolean") {
          setSidebarCollapsed(layout.sidebarCollapsed);
        }
        if (typeof layout.railVisible === "boolean") setRailVisible(layout.railVisible);
        if (typeof layout.sidebarVisible === "boolean") setSidebarVisible(layout.sidebarVisible);
        if (typeof layout.inspectorVisible === "boolean") {
          setInspectorVisible(layout.inspectorVisible);
        }
        if (typeof layout.statusbarVisible === "boolean") {
          setStatusbarVisible(layout.statusbarVisible);
        }
        if (typeof layout.islands === "boolean") setIslands(layout.islands);
        if (typeof settings.language === "string") {
          setLocalePref(settings.language as LocalePreference);
        }
        if (settings.drafts && typeof settings.drafts === "object") {
          draftsRef.current = settings.drafts as Record<string, string>;
          setDrafts(draftsRef.current);
        }
      })
      .catch(() => {})
      .finally(() => setPrefsLoaded(true));
  }, []);

  useEffect(() => {
    if (!snapshot) return;
    const onKey = (event: KeyboardEvent) => {
      for (const command of snapshot.commands) {
        if (!command.keybinding) continue;
        if (!matchesKeybinding(command.keybinding, event)) continue;
        event.preventDefault();
        void invoke("commands:invoke", command.id).catch((error: unknown) => {
          pushToast(error instanceof Error ? error.message : String(error), "error");
        });
        return;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [snapshot?.commands, snapshot, pushToast]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || !event.shiftKey) return;
      if (event.key.toLowerCase() !== "s") return;
      event.preventDefault();
      toggleSidebar();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggleSidebar]);

  /**
   * macOS live-resize repaints the whole surface on every mouse move. Large
   * radial gradients and translucent chrome make that pass expensive, so the
   * shell flattens itself while the window is being dragged and restores the
   * gradients once the size settles.
   */
  useEffect(() => {
    let timer: number | undefined;
    const onResize = () => {
      document.body.classList.add("resizing-window");
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        document.body.classList.remove("resizing-window");
      }, 180);
    };
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("resize", onResize);
      window.clearTimeout(timer);
      document.body.classList.remove("resizing-window");
    };
  }, []);

  useEffect(() => {
    if (!overlayId) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) return;
      if (isEditableTarget(event.target)) return;
      event.preventDefault();
      setOverlayId(undefined);
      void invoke("ui:closeOverlay");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [overlayId]);

  useEffect(() => {
    document.body.dataset.overlay = overlayId ?? "";
    document.body.dataset.overlaySection = overlaySection ?? "";
    window.dispatchEvent(
      new CustomEvent("workbench:overlay-state", { detail: { id: overlayId ?? null } }),
    );
  }, [overlayId, overlaySection]);

  /**
   * Aborts the running turn. Two shortcuts, and a guard that both of them need.
   *
   * The guard is the important part. This handler used to fire on Escape with only
   * `defaultPrevented` and `overlayId` in the way, which meant: pressing Escape to
   * dismiss a panel that does not call preventDefault (git, memory, palette,
   * processes, quick-open, search — seven of them) also killed the running turn,
   * silently. Escape-with-selection, Escape inside the composer, Escape while a
   * find bar was open: all of it aborted.
   *
   * So: Escape no longer aborts at all. It belongs to close/cancel, which is what
   * every panel in this app already uses it for. Aborting moved to:
   *
   *   mod+.    the platform's own stop gesture (macOS: Cmd+., Windows: Ctrl+.)
   *   ctrl+c   terminal habit, only where it cannot mean copy
   *
   * Both are opt-in (`settings.stopShortcut`, off by default). A keystroke that
   * ends a turn is easy to hit by accident, and the stop button is already in the
   * composer — so the shortcut is for people who want the terminal habit, not a
   * default everyone has to work around.
   */
  useEffect(() => {
    if (snapshot?.status !== "running") return;
    if (snapshot.stopShortcut !== true) return;
    const onKey = (event: KeyboardEvent) => {
      const abort = shouldAbortTurn(event, {
        running: true,
        overlayOpen: Boolean(overlayId),
        pluginPanelOpen: Boolean(pluginPanel),
        findOpen,
        editableTarget: isEditableTarget(event.target),
        defaultPrevented: event.defaultPrevented,
        composing: event.isComposing,
        selectionLength: String(window.getSelection() ?? "").length,
      });
      if (!abort) return;
      event.preventDefault();
      // Say so. The stop button is visible next to the running turn, but a
      // keystroke has no such anchor — without a word the turn just stops.
      pushToast(t("chat.turnAborted"), "info");
      void invoke("agent:abort").catch(() => {});
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [snapshot?.status, snapshot?.stopShortcut, overlayId, pluginPanel, findOpen, pushToast, t]);

  // Opening a file or tool focus event must be visible even if the user had
  // collapsed the inspector earlier; otherwise the target opens off-screen.
  useEffect(() => {
    const reveal = () => {
      setAutoPanels((previous) => ({ ...previous, inspector: false }));
      setInspectorVisible(true);
    };
    window.addEventListener("workbench:panel-focus", reveal);
    return () => window.removeEventListener("workbench:panel-focus", reveal);
  }, []);

  // Queued prompts live in the composer tray until they are actually sent, so
  // the transcript never shows a bubble parked under a turn it does not belong to.
  const visibleTranscript = useMemo(
    () => transcript.filter((item) => !(item.kind === "user" && item.pending)),
    [transcript],
  );
  /**
   * Whether the session has a plan the user would want to see. The floating
   * dock opens itself on this so a freshly created plan is visible without
   * hunting for a button. Same rule the plan panel paints from: the newest
   * `todo` / `update_plan` call, with at least one step that is not history.
   */
  const planActive = useMemo(() => {
    for (let index = visibleTranscript.length - 1; index >= 0; index -= 1) {
      const item = visibleTranscript[index];
      if (item?.kind !== "tool") continue;
      if (item.name !== "todo" && item.name !== "update_plan") continue;
      const details = item.details as { tasks?: unknown } | undefined;
      const args = item.args as { tasks?: unknown } | undefined;
      const tasks = Array.isArray(details?.tasks)
        ? details.tasks
        : Array.isArray(args?.tasks)
          ? args.tasks
          : undefined;
      if (!tasks) continue;
      return tasks.some(
        (task: { status?: string }) => task?.status !== "deleted" && task?.status !== "canceled",
      );
    }
    return false;
  }, [visibleTranscript]);
  const activeDialog = useMemo(() => Object.values(dialogs)[0], [dialogs]);
  const queuedPrompts = useMemo(
    () =>
      transcript
        .filter(
          (item): item is Extract<ChatItem, { kind: "user" }> =>
            item.kind === "user" && Boolean(item.pending),
        )
        .map((item) => ({
          id: item.id,
          text: item.text,
          images: item.images ?? [],
        })),
    [transcript],
  );

  if (bootError) {
    return (
      <main className="boot-screen boot-error">
        <AlertTriangle size={22} />
        <h1>{t("app.boot.failed")}</h1>
        <pre>{bootError}</pre>
      </main>
    );
  }

  if (!snapshot || !prefsLoaded) {
    return (
      <main className="boot-screen">
        <div className="boot-mark">
          <BrandMark />
        </div>
        <div className="boot-label">{t("app.boot.starting")}</div>
      </main>
    );
  }

  const plugins = snapshot.plugins;
  const activeSession = snapshot.sessions.find((session) => session.active);
  const title = activeSession?.name || activeSession?.firstMessage || t("app.untitled");
  const workspaceName = shortPath(snapshot.cwd).split("/").pop() ?? t("app.workspace");
  const draftKey = snapshot.activeSessionId ?? "unsaved";
  const sidebarEmpty =
    slotContributions(plugins, "sidebar.header").length +
      slotContributions(plugins, "sidebar.primary").length +
      slotContributions(plugins, "sidebar.bottom").length ===
    0;
  const railEmpty =
    slotContributions(plugins, "app.rail.top").length +
      slotContributions(plugins, "app.rail.bottom").length ===
    0;
  const asideEmpty = slotContributions(plugins, "chat.aside").length === 0;
  const inspectorEmpty = slotContributions(plugins, "right.panel").length === 0;
  const showRail = railVisible && !railEmpty;
  const showSidebar = sidebarVisible && !sidebarEmpty;
  const sidebarFolded = sidebarCollapsed || autoPanels.sidebar;
  const showInspector = inspectorVisible && !inspectorEmpty && !autoPanels.inspector;
  const overlay = slotContributions(plugins, "overlay").find(
    ({ contribution }) => contribution.id === overlayId,
  );
  const running = snapshot.status === "running";

  const closeOverlay = () => {
    setOverlayId(undefined);
    setOverlaySection(undefined);
    void invoke("ui:closeOverlay");
  };

  const startInspectorResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    resizeStart.current = { x: event.clientX, width: inspectorWidth };
    let latest = inspectorWidth;
    document.body.classList.add("resizing-inspector");
    const onMove = (move: PointerEvent) => {
      const start = resizeStart.current;
      if (!start) return;
      const reserved =
        (showRail ? RAIL_WIDTH : 0) +
        (showSidebar ? sidebarWidth : 0) +
        (islands && !inspectorExpanded ? ISLAND_CHROME_WIDTH : 0);
      latest = clampInspectorWidth(
        start.width + (start.x - move.clientX),
        window.innerWidth,
        reserved,
      );
      setInspectorWidth(latest);
    };
    const onUp = () => {
      resizeStart.current = null;
      document.body.classList.remove("resizing-inspector");
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      saveLayout({ inspectorWidth: Math.round(latest) });
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const startSidebarResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    sidebarResizeStart.current = { x: event.clientX, width: sidebarWidth };
    let latest = sidebarWidth;
    document.body.classList.add("resizing-sidebar");
    const onMove = (move: PointerEvent) => {
      const start = sidebarResizeStart.current;
      if (!start) return;
      const reserved =
        (showRail ? RAIL_WIDTH : 0) +
        (showInspector ? inspectorWidth : 0) +
        (islands && !inspectorExpanded ? ISLAND_CHROME_WIDTH : 0);
      latest = clampSidebarWidth(
        start.width + (move.clientX - start.x),
        window.innerWidth,
        reserved,
      );
      setSidebarWidth(latest);
    };
    const onUp = () => {
      sidebarResizeStart.current = null;
      document.body.classList.remove("resizing-sidebar");
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      saveLayout({ sidebarWidth: Math.round(latest) });
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  return (
    <I18nProvider locale={locale}>
    <div className="app" data-status={snapshot.status} data-testid="app-ready">
      <header className="titlebar">
        <div className="titlebar-left">
          {showSidebar ? (
            <button
              type="button"
              className={`titlebar-toggle${sidebarFolded ? "" : " active"}`}
              data-testid="sidebar-toggle"
              aria-pressed={!sidebarCollapsed}
              title={t("app.toggleSidebar")}
              aria-label={t("app.toggleSidebar")}
              onClick={toggleSidebar}
            >
              <PanelLeft size={15} />
            </button>
          ) : null}
          <span className="brand-name">WanderPilot</span>
        </div>
        <div className="titlebar-center">
          <span className="titlebar-session">{title}</span>
          <span className={`state-dot ${snapshot.status}`} />
        </div>
        <div className="titlebar-right">
          <Slot name="titlebar.right" plugins={plugins} runtime={runtime} />
          {!inspectorEmpty ? (
            <button
              type="button"
              className={`titlebar-toggle${showInspector ? " active" : ""}`}
              data-testid="inspector-toggle"
              aria-pressed={showInspector}
              title={t("app.toggleInspector")}
              aria-label={t("app.toggleInspector")}
              onClick={toggleInspector}
            >
              <PanelRight size={15} />
            </button>
          ) : null}
        </div>
      </header>

      <div
        className={`workspace${showRail ? "" : " no-rail"}${showSidebar ? "" : " no-sidebar"}${
          showInspector ? "" : " no-inspector"
        }${inspectorExpanded ? " inspector-expanded" : ""}${chatSheetOpen ? " chat-open" : ""}${
          sidebarFolded ? " sidebar-collapsed" : ""
        }${islands ? " islands" : ""}`}
        style={
          {
            "--sidebar-w": showSidebar ? `${sidebarWidth}px` : "0px",
            "--inspector-w": showInspector ? `${inspectorWidth}px` : "0px",
          } as CSSProperties
        }
      >
        {showRail ? (
          <aside className="rail" data-testid="activity-rail">
            <Slot name="app.rail.top" plugins={plugins} runtime={runtime} className="rail-top" />
            <Slot
              name="app.rail.bottom"
              plugins={plugins}
              runtime={runtime}
              className="rail-bottom"
            />
          </aside>
        ) : null}

        {showSidebar ? (
          <aside className="sidebar">
            <div
              className="sidebar-resizer"
              role="separator"
              aria-orientation="vertical"
              aria-label={t("app.resizeSidebar")}
              data-testid="sidebar-resizer"
              onPointerDown={startSidebarResize}
              onDoubleClick={() => {
                setSidebarWidth(DEFAULT_SIDEBAR_WIDTH);
                saveLayout({ sidebarWidth: DEFAULT_SIDEBAR_WIDTH });
              }}
            />
            <Slot name="sidebar.header" plugins={plugins} runtime={runtime} />
            <Slot name="sidebar.primary" plugins={plugins} runtime={runtime} className="sidebar-main" />
            <Slot name="sidebar.bottom" plugins={plugins} runtime={runtime} />
          </aside>
        ) : null}

        <main
          ref={chatSheetRef}
          className={`chat${inspectorExpanded && chatSheetMinimized ? " chat-minimized" : ""}`}
          style={
            chatSheetOffset.dx === 0 && chatSheetOffset.dy === 0
              ? undefined
              : ({
                  "--chat-sheet-dx": `${chatSheetOffset.dx}px`,
                  "--chat-sheet-dy": `${chatSheetOffset.dy}px`,
                } as CSSProperties)
          }
        >
          <button
            type="button"
            className="chat-sheet-handle"
            data-testid="chat-sheet-toggle"
            aria-expanded={chatSheetOpen}
            title={
              chatSheetOpen
                ? t("app.chatPanelCollapse")
                : t("app.chatPanelExpand")
            }
            onClick={() => {
              if (sheetSuppressClick.current) {
                sheetSuppressClick.current = false;
                return;
              }
              setChatSheetOpen((value) => !value);
            }}
            onPointerDown={startSheetDrag}
            onPointerMove={moveSheetDrag}
            onPointerUp={endSheetDrag}
            onPointerCancel={endSheetDrag}
            onContextMenu={(event) => {
              // Right-click resets the drag. Double-click cannot: the handle
              // already toggles on click, so a double-click also expanded the
              // sheet and moved the anchor the reset was landing on.
              if (chatSheetOffset.dx === 0 && chatSheetOffset.dy === 0) return;
              event.preventDefault();
              event.stopPropagation();
              sheetSuppressClick.current = true;
              resetSheetOffset();
            }}
          >
            <span className="chat-sheet-grip" aria-hidden="true" />
            <span className="chat-sheet-name">{title}</span>
            {running ? <span className="chat-sheet-live">{statusLabel(snapshot.status, t)}</span> : null}
            {chatSheetOpen ? <ChevronDown size={13} /> : <ChevronUp size={13} />}
          </button>
          {/* A sibling of the handle, not a child: a button inside a button is
              invalid HTML and Electron's parser hoists it out, which silently
              breaks the click target. */}
          <button
            type="button"
            className="chat-sheet-minimize"
            data-testid="chat-sheet-minimize"
            title={t("app.chatPanelMinimize")}
            aria-label={t("app.chatPanelMinimize")}
            onClick={() => {
              setChatSheetOpen(false);
              setChatSheetMinimized(true);
            }}
          >
            {/* Chevrons-in, not a minus: a bare minus reads as "collapse this
                row" (which the handle already does) and is nearly invisible at
                13px. Two arrows pointing into the corner say "put it away". */}
            <Minimize2 size={13} />
          </button>
          {/* The resting state: one pill in the corner. Only reachable while the
              inspector is maximized, because that is the only layout where the
              conversation covers the thing the user opened. */}
          {inspectorExpanded && chatSheetMinimized ? (
            <button
              type="button"
              className="chat-sheet-pill"
              data-testid="chat-sheet-pill"
              title={t("app.chatPanelRestore")}
              aria-label={t("app.chatPanelRestore")}
              onClick={() => setChatSheetMinimized(false)}
            >
              <MessageSquare size={15} />
              {running ? <span className="chat-sheet-pill-live" aria-hidden="true" /> : null}
            </button>
          ) : null}
          <div className="chat-header">
            <div className="chat-heading">
              <span className="chat-title">{title}</span>
              <span className="chat-subtitle">{shortPath(snapshot.cwd)}</span>
            </div>
            <Slot name="chat.header" plugins={plugins} runtime={runtime} />
            {!findOpen && !(overlayId && PAGE_OVERLAYS.has(overlayId)) ? (
              <FloatingDock
                plugins={plugins}
                runtime={runtime}
                title={workspaceName}
                subtitle={title}
                planTitle={workspaceName}
                planActive={planActive}
              />
            ) : null}
          </div>
          {!asideEmpty ? (
            /*
             * 右侧插槽是 `.chat` 的直接子元素，不是 `.chat-body` 里的第二列。
             *
             * 放在 body 里面的话，它会被 header 整个顶下去 —— header 52px
             * 加自己的 12px padding，一个 82px 的卡片从 110px 才开始，上面
             * 空了 64px，那正好是 header 在右边留下的空白。
             *
             * 提出来之后它跟 header 平级，从第一行起就占住第二列，卡片顶在
             * header 下沿，跟左边的会话标题齐平。
             */
            <aside className="chat-aside">
              <Slot name="chat.aside" plugins={plugins} runtime={runtime} />
            </aside>
          ) : null}
          <div className={`chat-body${asideEmpty ? "" : " with-aside"}`}>
            <section className={`chat-main${findOpen ? " find-open" : ""}`}>
              <MessageStream
                items={visibleTranscript}
                snapshot={snapshot}
                plugins={plugins}
                runtime={runtime}
                running={running}
                findOpen={findOpen}
                onCloseFind={() => setFindOpen(false)}
              />
              {transcriptView ? (
                <TranscriptDrawer
                  view={transcriptView}
                  snapshot={snapshot}
                  plugins={plugins}
                  runtime={runtime}
                  onClose={() => setTranscriptView(undefined)}
                />
              ) : null}
              {activeDialog ? (
                <ExtensionDialogCard
                  request={activeDialog}
                  onRespond={async (value) => {
                    const accepted = await invoke<boolean>(
                      "agent:ui-response",
                      activeDialog.id,
                      value,
                    );
                    if (!accepted) return;
                    setDialogs((current) => {
                      const next = { ...current };
                      delete next[activeDialog.id];
                      return next;
                    });
                  }}
                />
              ) : null}
              <Slot
                name="chat.activity"
                plugins={plugins}
                runtime={runtime}
                className="chat-activity"
              />
              <Composer
                key={draftKey}
                initialText={drafts[draftKey] ?? ""}
                onDraftChange={(text) => updateDraft(draftKey, text)}
                snapshot={snapshot}
                running={running}
                queued={queuedPrompts}
                plugins={plugins}
                runtime={runtime}
                onSend={async (text, context, images) => {
                  try {
                    await invoke("agent:prompt", { text, context, images });
                  } catch (error) {
                    pushToast(error instanceof Error ? error.message : String(error), "error");
                  }
                }}
                onSteer={async (text, context, images) => {
                  try {
                    const steered = await invoke<boolean>("agent:steer", { text, context, images });
                    if (!steered) await invoke("agent:prompt", { text, context, images });
                  } catch (error) {
                    pushToast(error instanceof Error ? error.message : String(error), "error");
                  }
                }}
                onEdit={async (original, text) => {
                  await invoke("agent:editPrompt", original, text);
                }}
                onAbort={async () => {
                  await invoke("agent:abort");
                }}
                onRefresh={refresh}
              />
            </section>
          </div>
        </main>

        {!inspectorEmpty && (inspectorMounted || showInspector) ? (
          <aside
            className={`inspector${showInspector ? "" : " is-hidden"}`}
            aria-hidden={!showInspector}
          >
            <div
              className="inspector-resizer"
              role="separator"
              aria-orientation="vertical"
              aria-label={t("app.resizeInspector")}
              data-testid="inspector-resizer"
              onPointerDown={startInspectorResize}
              onDoubleClick={() => {
                setInspectorWidth(DEFAULT_INSPECTOR_WIDTH);
                saveLayout({ inspectorWidth: DEFAULT_INSPECTOR_WIDTH });
              }}
            />
              <div className="inspector-main">
                <PanelDock
                  plugins={plugins}
                  runtime={runtime}
                  active={panelKey}
                  expanded={inspectorExpanded}
                  onToggleExpanded={() => {
                    setInspectorExpanded((value) => !value);
                    setChatSheetOpen(false);
                  }}
                  onSelect={(key) => {
                    setPanelKey(key);
                    saveLayout({ panel: key });
                  }}
                />
              </div>
          </aside>
        ) : null}

        {overlay && overlayId && PAGE_OVERLAYS.has(overlayId) ? (
          <section
            className={`app-page overlay-panel overlay-${overlayId.replace(/\./g, "-")}`}
            data-testid="app-page"
            data-overlay-section={overlaySection}
          >
            <PluginMount
              key={`${overlayId}:${overlaySection ?? ""}`}
              plugin={overlay.plugin}
              contribution={overlay.contribution}
              runtime={runtime}
            />
          </section>
        ) : null}
      </div>

      {statusbarVisible ? (
        <footer className="statusbar">
          <div className="statusbar-left">
            <span className={`status-pill ${snapshot.status}`}>
              <span className="status-dot" />
              {statusLabel(snapshot.status, t)}
            </span>
            <Slot name="statusbar.left" plugins={plugins} runtime={runtime} />
          </div>
          <div className="statusbar-right">
            <span className="status-mono">
              {t(`app.models.${snapshot.models.length === 1 ? "one" : "other"}`, {
                count: snapshot.models.length,
              })}
            </span>
            {snapshot.distribution?.hideInternals ? null : (
              <span className="status-mono">Pi {snapshot.piVersion}</span>
            )}
            <Slot name="statusbar.right" plugins={plugins} runtime={runtime} />
          </div>
        </footer>
      ) : null}

      {/*
        Always-on layer for ambient plugin UI (aquariums, wallpapers).
        It covers the window but is inert: `pointer-events: none` here, and a
        plugin re-enables events on its own elements. Without that, one plugin
        with a full-window container would make the whole app unclickable.
      */}
      <div className="persistent-overlay" data-testid="persistent-overlay">
        <Slot name="overlay.persistent" plugins={plugins} runtime={runtime} />
      </div>

      {overlay && overlayId && !PAGE_OVERLAYS.has(overlayId) ? (
        <div
          className="overlay-backdrop"
          data-testid="overlay"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeOverlay();
          }}
        >
          <div
            className={`overlay-panel overlay-${overlayId.replace(/\./g, "-")}`}
            data-overlay-section={overlaySection}
          >
            <PluginMount
              key={`${overlayId}:${overlaySection ?? ""}`}
              plugin={overlay.plugin}
              contribution={overlay.contribution}
              runtime={runtime}
            />
          </div>
        </div>
      ) : null}

      {pluginPanel
        ? (() => {
            const plugin = plugins.find((entry) => entry.id === pluginPanel.pluginId);
            if (!plugin) return null;
            return (
              <div
                className="overlay-backdrop plugin-panel-backdrop"
                data-testid="plugin-panel"
                onMouseDown={(event) => {
                  if (event.target === event.currentTarget) setPluginPanel(undefined);
                }}
              >
                <div
                  className="overlay-panel plugin-panel"
                  style={
                    pluginPanel.panel.width
                      ? { width: pluginPanel.panel.width }
                      : undefined
                  }
                >
                  <PluginMount
                    key={`${pluginPanel.pluginId}:${pluginPanel.panel.id}`}
                    plugin={plugin}
                    contribution={{
                      id: pluginPanel.panel.id,
                      slot: "overlay",
                      title: pluginPanel.panel.title,
                      entry: pluginPanel.panel.entry,
                      order: 0,
                    }}
                    runtime={runtime}
                  />
                </div>
              </div>
            );
          })()
        : null}

      <div className="toast-stack">
        {toasts.map((toast) => (
          <div className={`toast ${toast.tone}`} key={toast.id}>
            {toast.tone === "success" ? (
              <CheckCircle2 size={14} />
            ) : toast.tone === "error" || toast.tone === "warning" ? (
              <AlertTriangle size={14} />
            ) : (
              <Info size={14} />
            )}
            <span>{toast.message}</span>
            {toast.actions?.map((action) => (
              <button
                key={`${action.command}:${action.label}`}
                type="button"
                className="toast-action"
                onClick={() => {
                  setToasts((current) =>
                    current.filter((entry) => entry.id !== toast.id),
                  );
                  void invoke("commands:invoke", action.command, action.args).catch(
                    (error: unknown) => {
                      const message =
                        error instanceof Error ? error.message : String(error);
                      pushToast(message, "error");
                    },
                  );
                }}
              >
                {action.label}
              </button>
            ))}
          </div>
        ))}
      </div>

      {pluginProgress.length > 0 ? (
        <div className="progress-stack">
          {pluginProgress.map((card) => (
            <div className="progress-card" key={card.id}>
              <div className="progress-head">
                <span className="progress-title">
                  {card.title ?? t("app.progress.label")}
                </span>
                {typeof card.percent === "number" ? (
                  <span className="progress-percent">{Math.round(card.percent)}%</span>
                ) : null}
                {card.cancellable ? (
                  <button
                    type="button"
                    className="progress-cancel"
                    onClick={() => {
                      setPluginProgress((current) =>
                        current.filter((entry) => entry.id !== card.id),
                      );
                      void invoke("ui:progress-cancel", card.id);
                    }}
                  >
                    {t("app.progress.cancel")}
                  </button>
                ) : null}
              </div>
              {card.message ? <div className="progress-message">{card.message}</div> : null}
              <div className="progress-track">
                <div
                  className="progress-bar"
                  style={{
                    width: `${Math.max(0, Math.min(100, card.percent ?? 8))}%`,
                  }}
                />
              </div>
            </div>
          ))}
        </div>
      ) : null}

      {hostPrompt ? (
        <PluginPromptCard
          request={hostPrompt}
          onResolve={(value) => {
            const id = hostPrompt.id;
            setHostPrompt(undefined);
            void invoke("ui:resolve-prompt", id, value);
          }}
        />
      ) : null}
    </div>
    </I18nProvider>
  );
}

function shortPath(path: string): string {
  const parts = path.split("/").filter(Boolean);
  if (parts.length <= 3) return path;
  return `…/${parts.slice(-2).join("/")}`;
}

function statusLabel(status: WorkbenchSnapshot["status"], t: Translator): string {
  if (status === "running") return t("app.status.running");
  if (status === "error") return t("app.status.error");
  if (status === "booting") return t("app.status.booting");
  return t("app.status.ready");
}
