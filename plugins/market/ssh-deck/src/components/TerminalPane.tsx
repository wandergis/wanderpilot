import { useCallback, useEffect, useRef, useState } from "react";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import type { ITerminalOptions, ITheme } from "@xterm/xterm";
import "@xterm/xterm/css/xterm.css";
import type { PanelApi } from "../types";
import { base64ToBytes, call, textToBase64 } from "../lib/util";
import { Icon } from "./icons";

const cssVar = (name: string, fallback: string) => {
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value || fallback;
};

/** Terminal palette follows the workbench theme, so reloads and theme switches stay coherent. */
function readTheme(): ITheme {
  return {
    background: cssVar("--color-code-bg", "#14161a"),
    foreground: cssVar("--color-text", "#dcdcdc"),
    cursor: cssVar("--color-accent", "#7aa2f7"),
    cursorAccent: cssVar("--color-code-bg", "#14161a"),
    selectionBackground: cssVar("--color-selection", "rgba(122,162,247,.3)"),
    black: cssVar("--color-text-dim", "#5f6672"),
    red: cssVar("--color-danger", "#e06c75"),
    green: cssVar("--color-success", "#98c379"),
    yellow: cssVar("--color-warning", "#e5c07b"),
    blue: cssVar("--color-accent", "#61afef"),
    magenta: "#c678dd",
    cyan: "#56b6c2",
    white: cssVar("--color-text", "#dcdfe4"),
  };
}

function readOptions(fontFamily: string, fontSize: number): ITerminalOptions {
  return {
    fontFamily,
    fontSize,
    lineHeight: 1.25,
    letterSpacing: 0,
    cursorBlink: true,
    cursorStyle: "bar",
    scrollback: 5000,
    allowProposedApi: true,
    convertEol: false,
    macOptionIsMeta: true,
    theme: readTheme(),
  };
}

export function TerminalPane({
  api,
  sessionId,
  fontFamily,
  fontSize,
  onStatus,
  onOpenFiles,
}: {
  api: PanelApi;
  sessionId: string;
  /** Resolved from the workbench's own terminal setting; see `terminalFontStack`. */
  fontFamily: string;
  fontSize: number;
  onStatus: (text: string) => void;
  onOpenFiles?: () => void;
}) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const termRef = useRef<Terminal | null>(null);
  const shellRef = useRef<string | null>(null);
  const [phase, setPhase] = useState<"opening" | "ready" | "closed">("opening");
  const [failure, setFailure] = useState<{ title: string; hint: string } | null>(null);
  const [size, setSize] = useState({ cols: 0, rows: 0 });

  const copyAll = useCallback(async () => {
    const term = termRef.current;
    if (!term) return;
    term.selectAll();
    const text = term.getSelection();
    term.clearSelection();
    if (text) await api.ui.clipboard.writeText(text);
  }, [api]);

  const clear = useCallback(() => {
    termRef.current?.clear();
  }, []);

  /**
   * Applies a font change without rebuilding the terminal.
   *
   * The block below owns the xterm instance and the live shell; re-running it on
   * every settings change would drop the connection. Changing these two options
   * is enough — xterm re-measures and repaints, and the session never notices.
   */
  useEffect(() => {
    const term = termRef.current;
    if (!term) return;
    term.options.fontFamily = fontFamily;
    term.options.fontSize = fontSize;
  }, [fontFamily, fontSize]);

  useEffect(() => {
    const container = hostRef.current;
    if (!container) return;

    const term = new Terminal(readOptions(fontFamily, fontSize));
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(container);
    termRef.current = term;

    let disposed = false;
    let frame = 0;

    const sync = () => {
      if (disposed) return;
      try {
        fit.fit();
      } catch {
        /* container still collapsing */
      }
      const shellId = shellRef.current;
      if (shellId && term.cols > 0 && term.rows > 0) {
        void call(api, "shell.resize", { shellId, cols: term.cols, rows: term.rows }).catch(() => {});
      }
      setSize((prev) => (prev.cols === term.cols && prev.rows === term.rows ? prev : { cols: term.cols, rows: term.rows }));
    };

    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(sync);
    };

    const offData = api.rpc.on("shell:data", (payload) => {
      const event = payload as { sessionId: string; data: string };
      if (event?.sessionId !== sessionId) return;
      term.write(base64ToBytes(event.data));
    });

    const offExit = api.rpc.on("shell:exit", (payload) => {
      const event = payload as { sessionId: string };
      if (event?.sessionId !== sessionId) return;
      setPhase("closed");
      term.write("\r\n\x1b[38;5;244m── 会话已结束 ──\x1b[0m\r\n");
    });

    const offInput = term.onData((data) => {
      const shellId = shellRef.current;
      if (!shellId) return;
      void call(api, "shell.write", { shellId, data: textToBase64(data) }).catch(() => {});
    });

    const observer = new ResizeObserver(schedule);
    observer.observe(container);
    const offTheme = api.events.on("theme", () => {
      term.options.theme = readTheme();
      term.options.fontFamily = fontFamily;
    });

    schedule();

    void (async () => {
      try {
        const opened = await call<{ shellId: string; buffer: string }>(api, "shell.open", {
          sessionId,
          cols: term.cols || 100,
          rows: term.rows || 30,
        });
        if (disposed) return;
        shellRef.current = opened.shellId;
        if (opened.buffer) term.write(base64ToBytes(opened.buffer));
        setPhase("ready");
        schedule();
        term.focus();
      } catch (error) {
        if (disposed) return;
        const message = (error as Error).message;
        setPhase("closed");
        // A git server or an appliance refusing a PTY is not a bug in the panel:
        // say what happened and what still works instead of a bare stack message.
        if (/pseudo-terminal|not a terminal|PTY/i.test(message)) {
          setFailure({
            title: "这台主机不接受终端",
            hint: "git 服务器和设备类主机通常关闭了 PTY。文件与信息标签仍然可用。",
          });
        } else {
          setFailure({ title: "打不开终端", hint: message });
        }
        // Nothing written to the terminal: the card below says what happened and
        // what still works, in the reader's language. A line in here would either
        // repeat that or be decoration — the surface is meant to go quiet.
      }
    })();

    return () => {
      disposed = true;
      cancelAnimationFrame(frame);
      observer.disconnect();
      offData();
      offExit();
      offInput.dispose();
      offTheme();
      // The PTY stays alive so switching tabs keeps the running session;
      // the main module closes it on disconnect.
      term.dispose();
      termRef.current = null;
      shellRef.current = null;
    };
  }, [api, sessionId]);

  useEffect(() => {
    onStatus(
      phase === "opening" ? "正在打开 shell…" : phase === "closed" ? "shell 已结束" : "",
    );
  }, [onStatus, phase]);

  return (
    <div className="sd-term">
      {/* Above the surface, not below it. A band at the bottom reads like a
          footer and gets skipped; the same band at the top is the first thing
          you see when the terminal comes up empty, which is exactly when you
          need to know why. */}
      {failure && (
        <div className="sd-fail" role="status">
          <strong>{failure.title}</strong>
          <p>{failure.hint}</p>
          {onOpenFiles && (
            <button type="button" className="sd-btn tiny" onClick={onOpenFiles}>
              <Icon name="folder" size={11} /> 打开文件
            </button>
          )}
        </div>
      )}
      <div className="sd-term-surface" ref={hostRef} />
      <div className="sd-term-bar">
        <span className="sd-term-status">
          <i className={phase === "ready" ? "sd-live" : "sd-idle"} />
          {phase === "opening" ? "正在打开…" : phase === "closed" ? "已结束" : `${size.cols}×${size.rows}`}
        </span>
        <span className="sd-term-actions">
          <button type="button" className="sd-mini-btn" title="复制全部输出" onClick={() => void copyAll()}>
            <IconCopy />
          </button>
          <button type="button" className="sd-mini-btn" title="清屏（只清本地显示）" onClick={clear}>
            <IconClear />
          </button>
        </span>
      </div>
    </div>
  );
}

function IconCopy() {
  return (
    <svg width={12} height={12} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7}>
      <rect x="8" y="8" width="12" height="12" rx="1.5" />
      <path d="M16 5V4.5A1.5 1.5 0 0 0 14.5 3h-10A1.5 1.5 0 0 0 3 4.5v10A1.5 1.5 0 0 0 4.5 16H5" />
    </svg>
  );
}

function IconClear() {
  return (
    <svg width={12} height={12} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7}>
      <path d="M4 17h16" />
      <path d="m6 9 3-3 8 8-3 3H8l-2-2Z" />
    </svg>
  );
}