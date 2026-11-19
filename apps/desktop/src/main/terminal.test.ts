import { describe, expect, it } from "vitest";
import { TerminalService, terminalEnv, type PtyProcess } from "./terminal";

describe("terminalEnv", () => {
  it("keeps workbench-only secrets out of user shells", () => {
    const key = "PI_MCP_ADAPTER_OAUTH_FILE_KEY";
    const previous = process.env[key];
    process.env[key] = "base64-key";
    try {
      expect(terminalEnv()).not.toHaveProperty(key);
    } finally {
      if (previous === undefined) delete process.env[key];
      else process.env[key] = previous;
    }
  });
});

function fakePty() {
  const dataListeners: Array<(data: string) => void> = [];
  const exitListeners: Array<(event: { exitCode: number }) => void> = [];
  const written: string[] = [];
  const size = { cols: 0, rows: 0 };
  const proc: PtyProcess = {
    pid: 999_999,
    onData(listener) {
      dataListeners.push(listener);
      return { dispose: () => {} };
    },
    onExit(listener) {
      exitListeners.push(listener);
      return { dispose: () => {} };
    },
    write(data) {
      written.push(data);
      if (data.includes("session-ok")) {
        queueMicrotask(() => {
          for (const listener of dataListeners) listener("session-ok\r\n");
        });
      }
    },
    resize(cols, rows) {
      size.cols = cols;
      size.rows = rows;
    },
    kill() {
      queueMicrotask(() => {
        for (const listener of exitListeners) listener({ exitCode: 130 });
      });
    },
  };
  return { proc, written, size };
}

async function waitExit(service: TerminalService, id: string, timeout = 8000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const run = service.list().find((entry) => entry.id === id);
    if (run && run.status !== "running") return run;
    await new Promise((resolve) => setTimeout(resolve, 40));
  }
  throw new Error("terminal run did not finish");
}

describe("TerminalService", () => {
  it("keeps a persistent shell session and streams its output", async () => {
    const fake = fakePty();
    const service = new TerminalService(
      process.cwd(),
      () => {},
      () => {},
      "/bin/sh",
      () => {},
      () => {},
      () => fake.proc,
    );
    const started = service.startSession();
    expect(started.running).toBe(true);
    expect(started.pid).toBe(999_999);
    service.writeSession("printf 'session-ok\\n'\n");
    const start = Date.now();
    while (Date.now() - start < 8000 && !service.sessionStatus().buffer.includes("session-ok")) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    expect(service.sessionStatus().buffer).toContain("session-ok");
    expect(fake.written.join("")).toContain("session-ok");
    const resized = service.resizeSession(132, 41);
    expect(resized.cols).toBe(132);
    expect(resized.rows).toBe(41);
    expect(fake.size).toEqual({ cols: 132, rows: 41 });
    const stopped = service.stopSession();
    expect(stopped.running).toBe(false);
    service.dispose();
  });

  it("streams stdout and records the exit code", async () => {
    const chunks: string[] = [];
    const service = new TerminalService(
      process.cwd(),
      (_id, chunk) => chunks.push(chunk),
      () => {},
      "/bin/sh",
    );
    const run = service.run("printf 'hello terminal'");
    const finished = await waitExit(service, run.id);
    expect(finished.exitCode).toBe(0);
    expect(finished.status).toBe("exited");
    expect(finished.output).toContain("hello terminal");
    expect(chunks.join("")).toContain("hello terminal");
    service.dispose();
  });

  it("runs independent PTY tabs with their own buffers and close lifecycle", async () => {
    const fakes: Array<ReturnType<typeof fakePty>> = [];
    const service = new TerminalService(
      process.cwd(),
      () => {},
      () => {},
      "/bin/sh",
      () => {},
      () => {},
      () => {
        const fake = fakePty();
        fakes.push(fake);
        return fake.proc;
      },
    );
    const first = service.startSession();
    const second = service.createSession();
    expect(service.sessionsList()).toHaveLength(2);
    expect(new Set([first.id, second.id]).size).toBe(2);
    expect(service.sessionStatus().id).toBe(second.id);

    service.writeSession("printf 'session-ok\\n'\n", first.id);
    service.writeSession("printf 'session-ok\\n'\n", second.id);
    const start = Date.now();
    while (Date.now() - start < 2000) {
      const [a, b] = service.sessionsList();
      if (a?.buffer.includes("session-ok") && b?.buffer.includes("session-ok")) break;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    const [a, b] = service.sessionsList();
    expect(a?.buffer).toContain("session-ok");
    expect(b?.buffer).toContain("session-ok");
    expect(fakes).toHaveLength(2);

    service.closeSession(first.id);
    expect(service.sessionsList()).toHaveLength(1);
    expect(service.sessionStatus().id).toBe(second.id);
    service.dispose();
  });

  it("reports failed commands", async () => {
    const service = new TerminalService(process.cwd(), () => {}, () => {}, "/bin/sh");
    const run = service.run("exit 3");
    const finished = await waitExit(service, run.id);
    expect(finished.exitCode).toBe(3);
    service.dispose();
  });
});
