import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  createAgentSession,
  DefaultResourceLoader,
  ModelRuntime,
  SessionManager,
  SettingsManager,
  type AgentSessionEvent,
} from "@earendil-works/pi-coding-agent";

const root = resolve(import.meta.dirname, "..");
const cwd = join(root, ".workbench", "sandbox");
const profile = join(root, ".workbench", "agent");
mkdirSync(cwd, { recursive: true });
mkdirSync(profile, { recursive: true });

const baseUrl = process.env.OPENAI_BASE_URL ?? "http://127.0.0.1:3425/v1";
const modelRuntime = await ModelRuntime.create({
  modelsPath: null,
  refreshOnCreate: false,
});

const loader = new DefaultResourceLoader({
  cwd,
  agentDir: profile,
  settingsManager: SettingsManager.inMemory({}, { projectTrusted: true }),
  extensionFactories: [
    (pi) => {
      pi.registerProvider("workbench", {
        name: "Workbench Gateway",
        baseUrl,
        apiKey: "$OPENAI_API_KEY",
        api: "openai-completions",
        models: [
          {
            id: "qoder/dfmodel",
            name: "DF Model",
            reasoning: false,
            input: ["text"],
            cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
            contextWindow: 128000,
            maxTokens: 8192,
          },
        ],
      });
    },
  ],
});
await loader.reload();

const settingsManager = SettingsManager.inMemory({}, { projectTrusted: true });
const { session } = await createAgentSession({
  cwd,
  modelRuntime,
  resourceLoader: loader,
  sessionManager: SessionManager.create(cwd, join(root, ".workbench", "sessions")),
  settingsManager,
});
await session.bindExtensions({});

console.log("providers:", modelRuntime.getProviders().map((provider) => provider.id).join(", "));
const model = session.modelRuntime.getModel("workbench", "qoder/dfmodel");
if (!model) throw new Error("gateway model not registered");
await session.setModel(model);
console.log("model:", session.model?.provider, session.model?.id);

let toolCalls = 0;
const toolLog: string[] = [];
const unsubscribe = session.subscribe((event: AgentSessionEvent) => {
  if (event.type === "message_update" && event.assistantMessageEvent.type === "text_delta") {
    process.stdout.write(event.assistantMessageEvent.delta);
  }
  if (event.type === "tool_execution_start") {
    toolCalls += 1;
    toolLog.push(`${event.toolName} ${JSON.stringify(event.args)}`);
  }
});

try {
  await session.prompt(
    "Create a file named hello-workbench.txt in the current directory containing exactly: pi workbench online. Then read it back and reply with one short sentence. Use tools.",
  );
} finally {
  unsubscribe();
  const text = session.getLastAssistantText?.() ?? "";
  console.log("\n\n--- result ---");
  console.log("assistant:", text.slice(0, 400));
  console.log("toolCalls:", toolCalls, toolLog);
  session.dispose();
}
