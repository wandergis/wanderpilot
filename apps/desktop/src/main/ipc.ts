import { transformImage } from "./image-transform";
import { ipcMain, shell } from "electron";
import type {
  AutomationInput,
  CaptureRect,
  DshImportSelection,
  DshMarketQuery,
  SkillMarketInstallInput,
  McpServerInput,
  MemoryAddInput,
  MemoryScope,
  MemoryUpdateInput,
  PluginCompletionRequest,
  ProviderImportSource,
  PickFileInput,
  SaveBinaryFileInput,
  SaveTextFileInput,
} from "@wanderpilot/plugin-api";
import type { WorkbenchCore } from "./workbench";
import type { UiPromptRequest } from "../shared/ipc";
import { inspectRuntimeCached, preparedRuntimePaths } from "./runtime";

type PromptBridgeInput =
  | string
  | {
      text: string;
      context?: Array<{ label: string; text: string }>;
      images?: Array<{ data: string; mimeType: string; name?: string }>;
    };

export function registerIpc(core: WorkbenchCore): void {
  // The loopback origin a dsh plugin's host half listens on. The shell rewrites
  // the plugin's relative fetches to it; see installHostFetch.
  ipcMain.handle("workbench:dsh:host-base", () => core.dshHostBase());
  ipcMain.handle("workbench:bootstrap", () => core.bootstrap());
  ipcMain.handle("workbench:snapshot", () => core.snapshot());
  ipcMain.handle("workbench:sessions:list", () => core.listSessions());
  ipcMain.handle("workbench:sessions:create", () => core.createSession());
  ipcMain.handle("workbench:sessions:select", (_event, id: string) => core.selectSession(id));
  ipcMain.handle("workbench:sessions:rename", (_event, id: string, name: string) =>
    core.renameSession(id, name),
  );
  ipcMain.handle("workbench:sessions:remove", (_event, id: string) => core.deleteSession(id));
  ipcMain.handle("workbench:sessions:pin", (_event, id: string, pinned: boolean) =>
    core.setSessionPinned(id, pinned),
  );
  ipcMain.handle("workbench:sessions:archive", (_event, id: string, archived: boolean) =>
    core.setSessionArchived(id, archived),
  );
  ipcMain.handle("workbench:sessions:export", (_event, id: string) => core.exportSession(id));
  ipcMain.handle("workbench:sessions:export-as", (_event, id: string) =>
    core.exportSessionAs(id),
  );
  ipcMain.handle("workbench:sessions:checkpoints", () => core.sessionCheckpoints());
  ipcMain.handle("workbench:sessions:rewind", (_event, entryId: string) =>
    core.rewindSession(entryId),
  );
  ipcMain.handle("workbench:sessions:fork", (_event, entryId: string) =>
    core.forkSession(entryId),
  );

  ipcMain.handle("workbench:agent:prompt", (_event, input: PromptBridgeInput) =>
    core.prompt(input),
  );
  ipcMain.handle("workbench:agent:steer", (_event, input: PromptBridgeInput) =>
    core.steer(input),
  );
  ipcMain.handle("workbench:agent:abort", () => core.abort());
  ipcMain.handle(
    "workbench:agent:ui-response",
    (_event, id: string, value: string | boolean | undefined) =>
      core.respondToUiRequest(id, value),
  );
  ipcMain.handle("workbench:agent:editPrompt", (_event, original: string, text: string) =>
    core.editPrompt(original, text),
  );
  ipcMain.handle("workbench:agent:cancelQueued", (_event, id: string) => core.cancelQueued(id));
  ipcMain.handle("workbench:agent:reorderQueued", (_event, id: string, index: number) =>
    core.reorderQueued(id, index),
  );
  ipcMain.handle("workbench:agent:turnCheckpoints", () => core.turnCheckpoints());
  ipcMain.handle("workbench:agent:restoreTurn", (_event, turnId: string) =>
    core.restoreTurnFiles(turnId),
  );
  ipcMain.handle("workbench:workspace:state", () => core.workspaceState());
  ipcMain.handle("workbench:workspace:snapshot", () => core.workspaceSnapshot());
  ipcMain.handle("workbench:workspace:switch", (_event, path: string) =>
    core.switchWorkspace(path),
  );
  ipcMain.handle("workbench:workspace:pick", () => core.pickWorkspace());
  ipcMain.handle("workbench:workspace:projects", () => core.listProjects());
  ipcMain.handle("workbench:workspace:remove", (_event, path: string) =>
    core.removeProject(path),
  );
  ipcMain.handle("workbench:workspace:alias", (_event, path: string, alias: string) =>
    core.setProjectAlias(path, alias),
  );
  ipcMain.handle("workbench:workspace:sessions", (_event, path: string) =>
    core.listProjectSessions(path),
  );
  ipcMain.handle("workbench:workspace:open-session", (_event, path: string, id: string) =>
    core.openProjectSession(path, id),
  );
  ipcMain.handle("workbench:workspace:new-session", (_event, path: string) =>
    core.newProjectSession(path),
  );
  ipcMain.handle("workbench:workspace:worktree", (_event, name?: string) =>
    core.createWorktree(name),
  );
  ipcMain.handle("workbench:workspace:worktrees", () => core.listWorktrees());
  ipcMain.handle("workbench:workspace:remove-worktree", (_event, path: string) =>
    core.removeWorktree(path),
  );
  ipcMain.handle("workbench:catalog:list", () => core.listCatalog());
  ipcMain.handle("workbench:catalog:install", (_event, id: string) =>
    core.installCatalogEntry(id),
  );
  ipcMain.handle("workbench:agent:models", () => core.listModels());
  ipcMain.handle("workbench:agent:refresh-models", (_event, options?: { apply?: boolean }) =>
    core.refreshModels(options ?? {}),
  );
  ipcMain.handle(
    "workbench:agent:complete",
    (_event, pluginId: string, request: PluginCompletionRequest) =>
      core.complete(pluginId, request),
  );
  ipcMain.handle(
    "workbench:usage:stats",
    (_event, options?: { days?: number; force?: boolean }) => core.usageStats(options),
  );
  ipcMain.handle("workbench:agent:capabilities", () => core.capabilities());
  ipcMain.handle("workbench:agent:subagents", () => core.subagents());
  ipcMain.handle("workbench:agent:subagent-chat", (_event, id: string) => core.subagentChat(id));
  ipcMain.handle("workbench:agent:setModel", (_event, provider: string, id: string) =>
    core.setModel(provider, id),
  );
  ipcMain.handle("workbench:agent:context", () => core.agentContext());
  ipcMain.handle("workbench:agent:compact", (_event, instructions?: string) =>
    core.agentCompact(instructions),
  );
  ipcMain.handle("workbench:agent:thinking", (_event, level: string) =>
    core.agentSetThinking(level),
  );
  /*
   * 会话接入了哪些工作台。
   *
   * 面板调 `set` 来「接入 / 断开」，宿主立即生效（不用重建会话），并落盘。
   * `list` 给界面判断按钮该显示「接入 GIS」还是「已接入」。
   */
  ipcMain.handle("workbench:agent:toolkits", () => core.agentToolkits());
  ipcMain.handle("workbench:agent:set-toolkits", (_event, toolkits: string[]) =>
    core.agentSetToolkits(toolkits),
  );
  ipcMain.handle("workbench:agent:skills", () => core.agentSkills());
  ipcMain.handle("workbench:agent:skill-file", (_event, baseDir: string) =>
    core.readSkillFile(baseDir),
  );
  ipcMain.handle("workbench:agent:set-skill", (_event, baseDir: string, enabled: boolean) =>
    core.agentSetSkill(baseDir, enabled),
  );
  ipcMain.handle("workbench:agent:providers", () => core.agentProviders());
  ipcMain.handle("workbench:agent:provider-imports", (_event, sources?: ProviderImportSource[]) =>
    core.scanProviderImports(sources),
  );
  ipcMain.handle("workbench:agent:mcp", () => core.agentMcpServers());
  ipcMain.handle("workbench:agent:save-mcp", (_event, server: McpServerInput) =>
    core.agentSaveMcpServer(server),
  );
  ipcMain.handle("workbench:agent:save-mcp-json", (_event, json: string) =>
    core.agentSaveMcpServerJson(json),
  );
  ipcMain.handle("workbench:agent:remove-mcp", (_event, name: string) =>
    core.agentRemoveMcpServer(name),
  );
  ipcMain.handle("workbench:memory:list", () => core.memorySnapshot());
  ipcMain.handle("workbench:memory:projects", () => core.memoryProjects());
  ipcMain.handle("workbench:memory:instructions", () => core.memoryInstructions());
  ipcMain.handle("workbench:memory:create-instruction", (_event, scope: "global" | "project") =>
    core.memoryCreateInstruction(scope),
  );
  ipcMain.handle("workbench:runtime:inspect", () => {
    const paths = preparedRuntimePaths();
    if (!paths) return { tools: [], bundledDir: "" };
    return inspectRuntimeCached(paths.bundledDir);
  });
  ipcMain.handle("workbench:harness:list", () => core.harnessList());
  ipcMain.handle("workbench:harness:set-enabled", (_event, id: string, enabled: boolean) =>
    core.harnessSetEnabled(id, enabled),
  );
  ipcMain.handle("workbench:harness:install", (_event, source: string) =>
    core.harnessInstall(source),
  );
  ipcMain.handle("workbench:harness:remove", (_event, id: string) => core.harnessRemove(id));
  ipcMain.handle("workbench:dsh-import:scan", (_event, options?: { home?: string }) =>
    core.dshImportScan(options),
  );
  ipcMain.handle("workbench:dsh-import:pick-home", () => core.dshImportPickHome());
  ipcMain.handle("workbench:dsh-import:market", (_event, query?: DshMarketQuery) =>
    core.dshImportMarket(query),
  );
  ipcMain.handle("workbench:dsh-import:market-fetch", (_event, names: string[]) =>
    core.dshImportFetchMarket(names),
  );
  ipcMain.handle("workbench:dsh-import:import", (_event, selection: DshImportSelection) =>
    core.dshImportApply(selection),
  );
  ipcMain.handle("workbench:skills-market:search", (_event, query: string, limit?: number) =>
    core.skillMarketSearch(query, limit),
  );
  ipcMain.handle("workbench:skills-market:install", (_event, input: SkillMarketInstallInput) =>
    core.skillMarketInstall(input),
  );
  ipcMain.handle("workbench:skills-market:installed", () => core.skillMarketInstalled());
  ipcMain.handle("workbench:skills-market:check-updates", () => core.skillMarketCheckUpdates());
  ipcMain.handle("workbench:skills-market:update", (_event, path: string) =>
    core.skillMarketUpdate(path),
  );
  ipcMain.handle("workbench:skills-market:remove", (_event, path: string) =>
    core.skillMarketRemove(path),
  );
  ipcMain.handle("workbench:processes:list", () => core.processesList());
  ipcMain.handle("workbench:processes:output", (_event, id: string, tailLines?: number) =>
    core.processesOutput(id, tailLines),
  );
  ipcMain.handle(
    "workbench:processes:start",
    (_event, name: string, command: string, cwd?: string) =>
      core.processesStart(name, command, cwd),
  );
  ipcMain.handle("workbench:processes:kill", (_event, id: string) => core.processesKill(id));
  ipcMain.handle("workbench:processes:clear", () => core.processesClear());
  ipcMain.handle("workbench:scripts:list", () => core.projectScripts());
  ipcMain.handle(
    "workbench:memory:add",
    (_event, input: MemoryAddInput, projectPath?: string) =>
      core.memoryAdd(input, projectPath),
  );
  ipcMain.handle(
    "workbench:memory:update",
    (
      _event,
      scope: MemoryScope,
      id: string,
      patch: MemoryUpdateInput,
      projectPath?: string,
    ) => core.memoryUpdate(scope, id, patch, projectPath),
  );
  ipcMain.handle(
    "workbench:memory:remove",
    (_event, scope: MemoryScope, id: string, projectPath?: string) =>
      core.memoryRemove(scope, id, projectPath),
  );
  ipcMain.handle(
    "workbench:memory:clear",
    (_event, scope: MemoryScope, projectPath?: string) => core.memoryClear(scope, projectPath),
  );
  ipcMain.handle(
    "workbench:memory:set-enabled",
    (_event, scope: MemoryScope, enabled: boolean) => core.memorySetEnabled(scope, enabled),
  );
  ipcMain.handle("workbench:memory:set-auto-capture", (_event, enabled: boolean) =>
    core.memorySetAutoCapture(enabled),
  );
  ipcMain.handle("workbench:automations:list", () => core.automationsList());
  ipcMain.handle("workbench:automations:create", (_event, input: AutomationInput) =>
    core.automationsCreate(input),
  );
  ipcMain.handle(
    "workbench:automations:update",
    (_event, id: string, patch: Partial<AutomationInput>) => core.automationsUpdate(id, patch),
  );
  ipcMain.handle("workbench:automations:remove", (_event, id: string) =>
    core.automationsRemove(id),
  );
  ipcMain.handle("workbench:automations:runNow", (_event, id: string) =>
    core.automationsRunNow(id),
  );
  ipcMain.handle(
    "workbench:approval:resolve",
    (_event, id: string, decision: "allow" | "allow-session" | "deny") =>
      core.resolveApproval(id, decision),
  );

  ipcMain.handle("workbench:themes:list", () => core.listThemes());
  ipcMain.handle("workbench:themes:ghostty", () => core.listGhosttyThemes());
  ipcMain.handle("workbench:themes:apply-ghostty", (_event, id: string) =>
    core.applyGhosttyTheme(id),
  );
  ipcMain.handle("workbench:themes:active", () => core.activeTheme());
  ipcMain.handle("workbench:themes:apply", (_event, id: string) => core.applyTheme(id));

  ipcMain.handle("workbench:plugins:list", () => core.listPlugins());
  ipcMain.handle("workbench:plugins:install", (_event, path: string) => core.installPlugin(path));
  // Diagnostics are local-only by design. There is no upload handler here and
  // there must never be one — see the privacy section in the README.
  ipcMain.handle("workbench:diagnostics:list", () => core.diagnostics.snapshot());
  ipcMain.handle("workbench:diagnostics:clear", () => core.diagnostics.clear());
  ipcMain.handle("workbench:diagnostics:report", () => core.diagnostics.buildReport());
  ipcMain.handle("workbench:diagnostics:export", () => core.diagnostics.writeReport());
  ipcMain.handle("workbench:diagnostics:record", (_event, input: {
    level?: "error" | "warn" | "info";
    source?: "renderer" | "browser" | "terminal" | "plugin" | "agent";
    message: string;
    detail?: string;
    context?: Record<string, string>;
  }) => core.diagnostics.record(input));
  // Same as install, but symlinks instead of copying, so `plugins:reload` sees
  // edits made in the source folder. This is what the agent's plugin_install
  // tool uses while it is iterating.
  ipcMain.handle("workbench:plugins:link", (_event, path: string) => core.linkPlugin(path));
  ipcMain.handle("workbench:plugins:uninstall", (_event, id: string) => core.uninstallPlugin(id));
  ipcMain.handle("workbench:plugins:enable", (_event, id: string) =>
    core.setPluginEnabled(id, true),
  );
  ipcMain.handle("workbench:plugins:disable", (_event, id: string) =>
    core.setPluginEnabled(id, false),
  );
  ipcMain.handle("workbench:plugins:reload", (_event, id: string) => core.reloadPlugin(id));
  ipcMain.handle("workbench:plugins:logs", (_event, id: string) => core.pluginLogs(id));
  ipcMain.handle("workbench:plugins:clear-logs", (_event, id: string) =>
    core.clearPluginLogs(id),
  );
  ipcMain.handle("workbench:ui:progress-cancel", (_event, id: string) =>
    core.cancelPluginProgress(id),
  );
  ipcMain.handle(
    "workbench:plugins:report-error",
    (_event, id: string, message: string, kind?: "runtime" | "mount") =>
      core.reportPluginError(id, message, kind),
  );

  ipcMain.handle("workbench:pluginData:get", (_event, id: string) => core.getPluginData(id));
  ipcMain.handle("workbench:pluginData:set", (_event, id: string, data: unknown) =>
    core.setPluginData(id, data),
  );

  ipcMain.handle("workbench:pluginSettings:get", (_event, id: string) =>
    core.pluginSettings(id),
  );
  ipcMain.handle(
    "workbench:pluginSettings:set",
    (_event, id: string, patch: Record<string, string | number | boolean>) =>
      core.setPluginSettings(id, patch),
  );
  ipcMain.handle("workbench:secrets:keys", (_event, id: string) =>
    core.pluginSecretKeys(id),
  );
  ipcMain.handle("workbench:secrets:has", (_event, id: string, key: string) =>
    core.hasPluginSecret(id, key),
  );
  ipcMain.handle(
    "workbench:secrets:set",
    (_event, id: string, key: string, value: string) =>
      core.setPluginSecret(id, key, value),
  );
  ipcMain.handle("workbench:secrets:delete", (_event, id: string, key: string) =>
    core.deletePluginSecret(id, key),
  );
  ipcMain.handle(
    "workbench:pluginRpc:invoke",
    (
      _event,
      targetId: string,
      callerId: string,
      channel: string,
      payload?: unknown,
    ) => core.invokePluginRpc(targetId, callerId, channel, payload),
  );
  ipcMain.handle("workbench:pluginExports:consume", (_event, pluginId: string, id: string) =>
    core.consumePluginExport(pluginId, id),
  );

  ipcMain.handle("workbench:commands:invoke", (_event, id: string, args?: string) =>
    core.invokeCommand(id, args),
  );
  ipcMain.handle("workbench:commands:list", () => core.commands());

  ipcMain.handle("workbench:files:list", (_event, path?: string) => core.listFiles(path));
  ipcMain.handle("workbench:files:existing", (_event, paths: string[]) =>
    core.existingPaths(Array.isArray(paths) ? paths : []),
  );
  ipcMain.handle("workbench:files:tree", () => core.listTree());
  ipcMain.handle("workbench:files:read", (_event, path: string) => core.readFile(path));
  ipcMain.handle(
    "workbench:files:transcript-images",
    (_event, sessionPath: string, callId: string) => core.transcriptImages(sessionPath, callId),
  );
  ipcMain.handle("workbench:files:recent", () => core.recentArtifacts());
  ipcMain.handle("workbench:files:artifacts", () => core.listArtifacts());
  ipcMain.handle("workbench:files:thumbnail", (_event, path: string) =>
    core.artifactThumbnail(path),
  );
  ipcMain.handle("workbench:files:image", (_event, path: string, max?: number) =>
    core.artifactImage(path, max),
  );
  ipcMain.handle("workbench:files:open", (_event, path: string, line?: number) =>
    core.openFile(path, line),
  );
  ipcMain.handle(
    "workbench:files:write",
    (_event, path: string, content: string, expectedModified?: string) =>
      core.saveFile(path, content, expectedModified),
  );
  ipcMain.handle("workbench:search", (_event, query: string) => core.search(query));
  ipcMain.handle("workbench:files:revert", (_event, path: string) => core.revertChange(path));
  ipcMain.handle("workbench:files:revertHunk", (_event, path: string, index: number) =>
    core.revertHunk(path, index),
  );
  ipcMain.handle("workbench:files:rename", (_event, path: string, name: string) =>
    core.renameFile(path, name),
  );
  ipcMain.handle("workbench:files:delete", (_event, path: string) => core.deleteFile(path));
  ipcMain.handle("workbench:files:reveal", (_event, path: string) => core.revealFile(path));
  ipcMain.handle("workbench:files:save-copy", (_event, path: string) => core.saveFileCopy(path));
  ipcMain.handle("workbench:files:open-external", (_event, path: string) =>
    core.openFileExternal(path),
  );

  // Manual update check. The app does not self-update (unsigned builds cannot
  // clear Squirrel's signature comparison), so this returns a version + link and
  // the renderer decides how to present it.
  ipcMain.handle("workbench:updates:check", () => core.checkForUpdate());
  ipcMain.handle("workbench:updates:open", (_event, url: string) => {
    if (!/^https?:\/\//i.test(url)) return false;
    shell.openExternal(url);
    return true;
  });

  ipcMain.handle("workbench:changes:list", () => core.listChanges());

  ipcMain.handle("workbench:git:status", () => core.gitStatus());
  ipcMain.handle("workbench:git:diff", (_event, path: string, staged: boolean) =>
    core.gitDiff(path, staged),
  );
  ipcMain.handle("workbench:git:stage", (_event, paths: string[]) => core.gitStage(paths));
  ipcMain.handle("workbench:git:unstage", (_event, paths: string[]) => core.gitUnstage(paths));
  ipcMain.handle("workbench:git:commit", (_event, message: string) => core.gitCommit(message));
  ipcMain.handle("workbench:git:log", (_event, limit?: number) => core.gitLog(limit));
  ipcMain.handle("workbench:git:commit-detail", (_event, ref: string) => core.gitCommitDetail(ref));
  ipcMain.handle("workbench:git:init", () => core.gitInit());
  ipcMain.handle("workbench:git:branches", () => core.gitBranches());
  ipcMain.handle("workbench:git:worktrees", () => core.gitWorktrees());
  ipcMain.handle("workbench:git:worktree-add", (_event, options) => core.gitAddWorktree(options));
  ipcMain.handle("workbench:git:worktree-remove", (_event, path: string, force?: boolean) =>
    core.gitRemoveWorktree(path, force),
  );
  ipcMain.handle("workbench:git:worktree-prune", () => core.gitPruneWorktrees());
  ipcMain.handle("workbench:git:submodules", () => core.gitSubmodules());
  ipcMain.handle("workbench:git:submodule-update", (_event, paths?: string[]) =>
    core.gitUpdateSubmodules(paths),
  );
  ipcMain.handle("workbench:git:submodule-update-remote", (_event, paths?: string[]) =>
    core.gitUpdateSubmodulesRemote(paths),
  );
  ipcMain.handle("workbench:git:submodule-add", (_event, options) =>
    core.gitAddSubmodule(options),
  );
  ipcMain.handle("workbench:git:submodule-sync", () => core.gitSyncSubmodules());

  ipcMain.handle("workbench:terminal:run", (_event, command: string) => core.terminalRun(command));
  ipcMain.handle("workbench:terminal:stop", (_event, id: string) => core.terminalStop(id));
  ipcMain.handle("workbench:terminal:list", () => core.terminalList());
  ipcMain.handle("workbench:terminal:sessions", () => core.terminalSessions());
  ipcMain.handle("workbench:terminal:session-status", (_event, id?: string) =>
    core.terminalSessionStatus(id),
  );
  ipcMain.handle("workbench:terminal:session-create", () => core.terminalCreateSession());
  ipcMain.handle("workbench:terminal:session-select", (_event, id: string) =>
    core.terminalSelectSession(id),
  );
  ipcMain.handle("workbench:terminal:session-start", () => core.terminalStartSession());
  ipcMain.handle("workbench:terminal:session-write", (_event, data: string, id?: string) =>
    core.terminalWriteSession(data, id),
  );
  ipcMain.handle(
    "workbench:terminal:session-resize",
    (_event, cols: number, rows: number, id?: string) => core.terminalResizeSession(cols, rows, id),
  );
  ipcMain.handle("workbench:terminal:session-stop", (_event, id?: string) =>
    core.terminalStopSession(id),
  );
  ipcMain.handle("workbench:terminal:session-close", (_event, id?: string) =>
    core.terminalCloseSession(id),
  );
  ipcMain.handle("workbench:terminal:session-restart", (_event, id?: string) =>
    core.terminalRestartSession(id),
  );

  ipcMain.handle("workbench:browser:status", (_event, tabId?: string) =>
    core.browserStatus(tabId),
  );
  ipcMain.handle("workbench:browser:tabs", () => core.browserTabs());
  ipcMain.handle("workbench:browser:bind", (_event, tabId: string, guestId: number) =>
    core.browserBindTab(tabId, guestId),
  );
  ipcMain.handle("workbench:browser:unbind", (_event, tabId: string) =>
    core.browserUnbindTab(tabId),
  );
  ipcMain.handle("workbench:browser:select", (_event, tabId: string) => core.browserSelectTab(tabId));
  ipcMain.handle("workbench:browser:navigate", (_event, url: string, tabId?: string) =>
    core.browserNavigate(url, tabId),
  );
  ipcMain.handle(
    "workbench:browser:cdp",
    (_event, method: string, params?: Record<string, unknown>, tabId?: string) =>
      core.browserCdp(method, params, tabId),
  );
  ipcMain.handle("workbench:browser:evaluate", (_event, expression: string, tabId?: string) =>
    core.browserEvaluate(expression, tabId),
  );
  ipcMain.handle("workbench:browser:click", (_event, selector: string, tabId?: string) =>
    core.browserClick(selector, tabId),
  );
  ipcMain.handle("workbench:browser:type", (_event, text: string, selector?: string, tabId?: string) =>
    core.browserType(text, selector, tabId),
  );
  ipcMain.handle("workbench:browser:snapshot", (_event, limit?: number, tabId?: string) =>
    core.browserSnapshot(limit, tabId),
  );
  ipcMain.handle(
    "workbench:browser:screenshot",
    (_event, tabId?: string, options?: { mode?: "content" | "viewport" }) =>
      core.browserScreenshot(tabId, options),
  );
  ipcMain.handle(
    "workbench:browser:capture-image",
    (
      _event,
      tabId?: string,
      rect?: { x: number; y: number; width: number; height: number },
    ) => core.browserCaptureImage(tabId, rect),
  );
  ipcMain.handle(
    "workbench:browser:devtools",
    (_event, action: "open" | "close", tabId?: string) => core.browserDevTools(action, tabId),
  );

  ipcMain.handle("workbench:runtime:probe", (_event, input: unknown) => core.probeNetwork(input));
  ipcMain.handle("workbench:settings:get", () => core.getSettings());
  ipcMain.handle("workbench:settings:set", (_event, patch: Record<string, unknown>) =>
    core.updateSettings(patch),
  );

  ipcMain.handle("workbench:ui:showOverlay", (_event, id: string, section?: string) =>
    core.showOverlay(id, section),
  );
  ipcMain.handle("workbench:ui:closeOverlay", () => core.closeOverlay());
  ipcMain.handle("workbench:ui:copy-screenshot", (_event, rect: CaptureRect) =>
    core.copyScreenshot(rect),
  );
  // Bytes arrive as a Uint8Array from the renderer; structured clone keeps it
  // typed rather than turning it into a plain object.
  ipcMain.handle("workbench:ui:copy-image-bytes", (_event, bytes: Uint8Array) =>
    core.copyImageBytes(bytes),
  );
  // Runs in the main process because photon's wasm loader is a node build —
  // `require("util")` at the top — so it cannot be loaded in a sandboxed
  // renderer. Returning the encoded result rather than bytes keeps the preview
  // and the payload from being built twice.
  ipcMain.handle("workbench:ui:prepare-image", (_event, bytes: Uint8Array) =>
    transformImage(bytes),
  );
  ipcMain.handle(
    "workbench:ui:copy-document-screenshot",
    (_event, input: { document: string; script?: string; width?: number }) =>
      core.copyDocumentScreenshot(input),
  );
  ipcMain.handle("workbench:ui:save-text-file", (_event, input: SaveTextFileInput) =>
    core.saveTextFile(input),
  );
  ipcMain.handle("workbench:ui:save-binary-file", (_event, input: SaveBinaryFileInput) =>
    core.saveBinaryFile(input),
  );
  ipcMain.handle("workbench:ui:pick-file", (_event, input: unknown) =>
    core.pickFile((input ?? {}) as PickFileInput),
  );
  ipcMain.handle("workbench:ui:toast", (_event, message: string, tone: string) => {
    core.toast(message, tone);
  });
  ipcMain.handle("workbench:ui:resolve-prompt", (_event, id: string, value?: string) =>
    core.resolvePrompt(id, value),
  );
  ipcMain.handle("workbench:ui:prompt", (_event, request: Omit<UiPromptRequest, "id">) =>
    core.showPrompt(request),
  );
  ipcMain.handle("workbench:ui:clipboard-write", (_event, text: string) =>
    core.writeClipboard(text),
  );
  ipcMain.handle("workbench:ui:clipboard-write-image", (_event, dataUrl: string) =>
    core.writeClipboardImage(dataUrl),
  );
  ipcMain.handle("workbench:ui:clipboard-read", () => core.readClipboard());
  ipcMain.handle("workbench:ui:openExternal", (_event, url: string) => core.openExternal(url));
}
