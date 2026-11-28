import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { basename } from "node:path";
import type { TerminalRun, TerminalSessionStatus } from "@wanderpilot/plugin-api";
import { defaultShell } from "./platform";

const OUTPUT_LIMIT = 200_000;
const HISTORY_LIMIT = 20;
const DEFAULT_COLS = 100;
const DEFAULT_ROWS = 30;

export interface PtyProcess {
  pid: number;
  onData: (listener: (data: string) => void) => { dispose: () => void };
  onExit: (listener: (event: { exitCode: number }) => void) => { dispose: () => void };
  write: (data: string) => void;
  resize: (cols: number, rows: number) => void;
  kill: (signal?: string) => void;
}

export interface PtySpawnOptions {
  cwd: string;
  env: Record<string, string>;
  cols: number;
  rows: number;
  name: string;
}

export type PtySpawner = (
  file: string,
  args: string[],
  options: PtySpawnOptions,
) => PtyProcess;

interface RunState extends TerminalRun {
  child?: ChildProcess;
}

interface SessionState {
  id: string;
  index: number;
  title: string;
  pty: PtyProcess;
  startedAt: number;
  buffer: string;
  running: boolean;
  exitCode?: number;
  cols: number;
  rows: number;
}

/**
 * Owns two terminal surfaces:
 *
 * - `run()` executes one command per child process (used by agent tooling and
 *   the command palette).
 * - `writeSession()` drives a persistent login shell through a real PTY
 *   (node-pty), so prompts, colors and full-screen TUI programs behave like a
 *   native terminal.
 *
 * Both start their own process group so Stop reaches grandchildren such as a
 * dev server's workers.
 */
export class TerminalService {
  private readonly runs = new Map<string, RunState>();
  private readonly order: string[] = [];
  private readonly sessions = new Map<string, SessionState>();
  private readonly sessionOrder: string[] = [];
  private activeSessionId?: string;
  private nextSessionIndex = 1;

  constructor(
    private readonly cwd: string,
    private readonly onData: (id: string, chunk: string, stream: "stdout" | "stderr") => void,
    private readonly onExit: (run: TerminalRun) => void,
    private readonly shell = defaultShell(),
    private readonly onSessionData: (id: string, chunk: string) => void = () => {},
    private readonly onSessionChange: (status: TerminalSessionStatus) => void = () => {},
    // Tests inject an in-memory pty so they never load the native addon.
    private readonly spawnPty?: PtySpawner,
  ) {}

  private publicSession(session: SessionState): TerminalSessionStatus {
    return {
      id: session.id,
      index: session.index,
      title: session.title,
      running: session.running,
      pid: session.pty.pid,
      shell: this.shell,
      cwd: this.cwd,
      startedAt: session.startedAt,
      exitCode: session.exitCode,
      cols: session.cols,
      rows: session.rows,
      buffer: session.buffer,
    };
  }

  private placeholderSession(): TerminalSessionStatus {
    return {
      id: "",
      index: 0,
      title: basename(this.shell),
      running: false,
      shell: this.shell,
      cwd: this.cwd,
      buffer: "",
    };
  }

  private resolveSession(id?: string): SessionState | undefined {
    const target = id ?? this.activeSessionId;
    if (target) return this.sessions.get(target);
    return this.sessionOrder.length > 0 ? this.sessions.get(this.sessionOrder[0]!) : undefined;
  }

  sessionsList(): TerminalSessionStatus[] {
    return this.sessionOrder
      .map((id) => this.sessions.get(id))
      .filter((session): session is SessionState => Boolean(session))
      .map((session) => this.publicSession(session));
  }

  sessionStatus(id?: string): TerminalSessionStatus {
    const session = this.resolveSession(id);
    return session ? this.publicSession(session) : this.placeholderSession();
  }

  startSession(): TerminalSessionStatus {
    const session = this.resolveSession();
    if (session) return this.publicSession(session);
    return this.createSession();
  }

  createSession(): TerminalSessionStatus {
    const spawner = this.spawnPty ?? loadNodePty();
    const pty = spawner(this.shell, ["-l"], {
      cwd: this.cwd,
      env: terminalEnv(),
      cols: DEFAULT_COLS,
      rows: DEFAULT_ROWS,
      name: "xterm-256color",
    });
    const index = this.nextSessionIndex++;
    const shellName = basename(this.shell);
    const id = `term-${randomUUID().slice(0, 8)}`;
    const session: SessionState = {
      id,
      index,
      title: index === 1 ? shellName : `${shellName} ${index}`,
      pty,
      startedAt: Date.now(),
      buffer: "",
      running: true,
      cols: DEFAULT_COLS,
      rows: DEFAULT_ROWS,
    };
    this.sessions.set(id, session);
    this.sessionOrder.push(id);
    this.activeSessionId = id;

    pty.onData((chunk) => {
      session.buffer = (session.buffer + chunk).slice(-OUTPUT_LIMIT);
      this.onSessionData(id, chunk);
    });
    pty.onExit(({ exitCode }) => {
      this.finishSession(session, exitCode);
    });
    this.onSessionChange(this.publicSession(session));
    return this.publicSession(session);
  }

  selectSession(id: string): TerminalSessionStatus {
    const session = this.sessions.get(id);
    if (!session) throw new Error(`Unknown terminal session ${id}`);
    this.activeSessionId = id;
    return this.publicSession(session);
  }

  resizeSession(cols: number, rows: number, id?: string): TerminalSessionStatus {
    const session = this.resolveSession(id);
    if (!session?.running) return session ? this.publicSession(session) : this.placeholderSession();
    const nextCols = clamp(Math.round(cols), 20, 400);
    const nextRows = clamp(Math.round(rows), 5, 200);
    if (session.cols === nextCols && session.rows === nextRows) {
      return this.publicSession(session);
    }
    session.cols = nextCols;
    session.rows = nextRows;
    try {
      session.pty.resize(nextCols, nextRows);
    } catch {
      // The shell may have exited between the running check and the resize.
    }
    return this.publicSession(session);
  }

  writeSession(data: string, id?: string): TerminalSessionStatus {
    let session = this.resolveSession(id);
    if (!session) session = this.sessions.get(this.createSession().id);
    if (!session) return this.placeholderSession();
    if (!session.running) session = this.sessions.get(this.restartSession(session.id).id) ?? session;
    try {
      session.pty.write(data);
    } catch {
      // Ignore writes racing with shell exit.
    }
    return this.publicSession(session);
  }

  stopSession(id?: string): TerminalSessionStatus {
    const session = this.resolveSession(id);
    if (!session) return this.placeholderSession();
    if (!session.running) return this.publicSession(session);
    this.killGroup(session.pty);
    this.finishSession(session, 130);
    return this.publicSession(session);
  }

  closeSession(id?: string): TerminalSessionStatus {
    const session = this.resolveSession(id);
    if (!session) return this.placeholderSession();
    const index = this.sessionOrder.indexOf(session.id);
    this.stopSession(session.id);
    this.sessions.delete(session.id);
    this.sessionOrder.splice(index, 1);
    if (this.activeSessionId === session.id) {
      this.activeSessionId =
        this.sessionOrder[Math.min(index, this.sessionOrder.length - 1)] ?? undefined;
    }
    this.onSessionChange(this.publicSession(session));
    return this.publicSession(session);
  }

  restartSession(id?: string): TerminalSessionStatus {
    const session = this.resolveSession(id);
    if (!session) return this.startSession();
    const { id: sessionId, index, title } = session;
    this.stopSession(sessionId);
    const spawner = this.spawnPty ?? loadNodePty();
    const pty = spawner(this.shell, ["-l"], {
      cwd: this.cwd,
      env: terminalEnv(),
      cols: session.cols,
      rows: session.rows,
      name: "xterm-256color",
    });
    const next: SessionState = {
      id: sessionId,
      index,
      title,
      pty,
      startedAt: Date.now(),
      buffer: "",
      running: true,
      cols: session.cols,
      rows: session.rows,
    };
    this.sessions.set(sessionId, next);
    this.activeSessionId = sessionId;
    pty.onData((chunk) => {
      next.buffer = (next.buffer + chunk).slice(-OUTPUT_LIMIT);
      this.onSessionData(sessionId, chunk);
    });
    pty.onExit(({ exitCode }) => {
      this.finishSession(next, exitCode);
    });
    this.onSessionChange(this.publicSession(next));
    return this.publicSession(next);
  }

  run(command: string): TerminalRun {
    const text = command.trim();
    if (!text) throw new Error("Command is empty");
    const id = randomUUID();
    const child = spawn(this.shell, ["-lc", text], {
      cwd: this.cwd,
      env: { ...terminalEnv(), TERM: "dumb", FORCE_COLOR: "0" },
      detached: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    const run: RunState = {
      id,
      command: text,
      cwd: this.cwd,
      status: "running",
      startedAt: Date.now(),
      output: "",
      child,
    };
    this.runs.set(id, run);
    this.order.push(id);
    this.trimHistory();

    child.stdout?.on("data", (chunk: Buffer) => this.append(run, chunk.toString(), "stdout"));
    child.stderr?.on("data", (chunk: Buffer) => this.append(run, chunk.toString(), "stderr"));
    child.on("error", (error) => {
      this.append(run, `${error.message}\n`, "stderr");
      this.finish(run, 1, "exited");
    });
    child.on("exit", (code, signal) => {
      const killed = run.status === "killed" || signal === "SIGTERM" || signal === "SIGKILL";
      this.finish(run, code ?? (killed ? 130 : 1), killed ? "killed" : "exited");
    });
    return this.publicRun(run);
  }

  stop(id: string): TerminalRun {
    const run = this.runs.get(id);
    if (!run) throw new Error(`Unknown terminal run ${id}`);
    if (run.status !== "running") return this.publicRun(run);
    run.status = "killed";
    const pid = run.child?.pid;
    if (pid) {
      try {
        process.kill(-pid, "SIGTERM");
      } catch {
        run.child?.kill("SIGTERM");
      }
      setTimeout(() => {
        try {
          process.kill(-pid, "SIGKILL");
        } catch {
          // already gone
        }
      }, 2500).unref();
    }
    return this.publicRun(run);
  }

  list(): TerminalRun[] {
    return this.order.map((id) => this.publicRun(this.runs.get(id)!)).reverse();
  }

  dispose(): void {
    for (const id of this.order) {
      const run = this.runs.get(id);
      if (run?.status === "running") this.stop(id);
    }
    for (const session of this.sessions.values()) {
      if (session.running) this.stopSession(session.id);
    }
  }

  private finishSession(session: SessionState, exitCode: number): void {
    if (!session.running) return;
    session.running = false;
    session.exitCode = exitCode;
    this.onSessionChange(this.publicSession(session));
  }

  private killGroup(pty: PtyProcess): void {
    const pid = pty.pid;
    if (!pid) return;
    try {
      process.kill(-pid, "SIGTERM");
    } catch {
      pty.kill();
    }
    setTimeout(() => {
      try {
        process.kill(-pid, "SIGKILL");
      } catch {
        // already gone
      }
    }, 2500).unref();
  }

  private append(run: RunState, chunk: string, stream: "stdout" | "stderr") {
    if (run.output.length < OUTPUT_LIMIT) {
      run.output = (run.output + chunk).slice(0, OUTPUT_LIMIT);
    }
    this.onData(run.id, chunk, stream);
  }

  private finish(run: RunState, exitCode: number, status: "exited" | "killed") {
    if (run.status === "exited" || run.status === "killed") return;
    run.status = status;
    run.exitCode = exitCode;
    run.endedAt = Date.now();
    run.child = undefined;
    this.onExit(this.publicRun(run));
  }

  private publicRun(run: RunState): TerminalRun {
    const { child, ...rest } = run;
    void child;
    return { ...rest };
  }

  private trimHistory() {
    while (this.order.length > HISTORY_LIMIT) {
      const id = this.order.shift();
      if (id) this.runs.delete(id);
    }
  }
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

/** Workbench-internal secrets that user shells must never inherit. */
const INTERNAL_ENV_KEYS = new Set(["PI_MCP_ADAPTER_OAUTH_FILE_KEY"]);

export function terminalEnv(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (typeof value === "string" && !INTERNAL_ENV_KEYS.has(key)) env[key] = value;
  }
  env.TERM = "xterm-256color";
  env.COLORTERM = "truecolor";
  env.FORCE_COLOR = "1";
  return env;
}

function loadNodePty(): PtySpawner {
  const require = createRequire(import.meta.url);
  const pty = require("node-pty") as { spawn: PtySpawner };
  return (file, args, options) => pty.spawn(file, args, options);
}
