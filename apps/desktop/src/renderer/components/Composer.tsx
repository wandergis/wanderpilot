import { Fragment, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  AtSign,
  ArrowUp,
  Boxes,
  Brain,
  Check,
  ChevronDown,
  CornerDownRight,
  FileText,
  Folder,
  GripVertical,
  Image,
  ListEnd,
  Loader2,
  Plus,
  Pencil,
  Search,
  ShieldCheck,
  Square,
  Trash2,
  Unlock,
  X,
} from "lucide-react";
import type {
  ContextDocument,
  PluginSnapshot,
  PromptImage,
  WorkbenchSnapshot,
} from "@wanderpilot/plugin-api";
import { invoke } from "../bridge";
import { looksLikeImage, prepareImage } from "../image-intake";
import { FileTypeIcon } from "../file-icons";
import { ProviderBrandMark } from "./ProviderBrandMark";
import { CapabilityMark } from "./CapabilityMark";
import { modelLabel, splitModelId } from "../model-id";
import { formatTokenCount } from "@wanderpilot/plugin-api/format";
import { ImageLightbox } from "./ImageLightbox";
import { findMention, removeMention } from "../mention";
import {
  buildSlashItems,
  findSlash,
  isComposerTokenKind,
  slashLabel,
  splitSlash,
  type SlashItem,
  type SlashKind,
} from "../slash";
import type { LoadedContextProvider, PluginRuntime } from "../plugin-runtime";
import { useI18n } from "../i18n";
import { Slot } from "./Slot";
import { SlashIcon } from "./SlashIcon";
import { WorkbenchBar } from "./WorkbenchBar";

interface Attachment {
  providerId: string;
  providerTitle: string;
  id: string;
  label: string;
  detail?: string;
  /** `file` draws the workspace file-type icon instead of the generic one. */
  kind?: "file";
}

interface Suggestion extends Attachment {
  key: string;
}

interface ComposerImage extends PromptImage {
  id: string;
  preview: string;
}

interface ComposerFile {
  id: string;
  name: string;
  text: string;
  bytes: number;
}

/** A prompt that was sent while a turn was running and waits its turn. */
interface QueuedPrompt {
  id: string;
  text: string;
  images: PromptImage[];
}

const TEXT_EXTENSIONS = new Set([
  "c",
  "cc",
  "conf",
  "cpp",
  "css",
  "csv",
  "env",
  "go",
  "h",
  "hpp",
  "html",
  "ini",
  "java",
  "js",
  "json",
  "jsx",
  "log",
  "md",
  "mjs",
  "py",
  "rb",
  "rs",
  "scss",
  "sh",
  "sql",
  "svg",
  "toml",
  "ts",
  "tsx",
  "txt",
  "xml",
  "yaml",
  "yml",
  "zsh",
]);
const MAX_IMAGES = 4;
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const MAX_FILES = 8;
const MAX_FILE_BYTES = 256 * 1024;

const SLASH_GROUP_KEY: Record<SlashKind, string> = {
  workbench: "slash.group.workbench",
  builtin: "slash.group.builtin",
  skill: "slash.group.skill",
  prompt: "slash.group.prompt",
  extension: "slash.group.extension",
};

/**
 * `@` results and chips: workspace files get their type icon, everything else
 * keeps the generic document glyph.
 */
function ContextGlyph({ id, kind, size }: { id: string; kind?: "file"; size: number }) {
  if (kind === "file") return <FileTypeIcon path={id} size={size} />;
  return <FileText size={size} />;
}

function fileExtension(name: string): string {
  return name.includes(".") ? name.split(".").pop()!.toLowerCase() : "";
}

function isTextFile(file: File): boolean {
  if (file.type.startsWith("text/")) return true;
  if (file.type === "application/json") return true;
  return TEXT_EXTENSIONS.has(fileExtension(file.name));
}

function providerLabel(provider: string): string {
  return provider
    .split(/[-_.]/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function levelLabel(level: string, t: (key: string) => string): string {
  if (["off", "minimal", "low", "medium", "high", "xhigh"].includes(level)) {
    return t(`composer.level.${level}`);
  }
  return level.charAt(0).toUpperCase() + level.slice(1);
}

/** Narrow composer: keep the level readable instead of collapsing to an icon. */
function levelShortLabel(level: string, t: (key: string) => string, locale: string): string {
  if (locale === "zh-CN") return levelLabel(level, t);
  if (level === "xhigh") return "X-High";
  if (level === "minimal") return "Min";
  if (level === "medium") return "Med";
  return levelLabel(level, t);
}

export function Composer({
  initialText,
  onDraftChange,
  snapshot,
  running,
  queued = [],
  plugins,
  runtime,
  onSend,
  onSteer,
  onEdit,
  onAbort,
  onRefresh,
}: {
  initialText: string;
  onDraftChange: (text: string) => void;
  snapshot: WorkbenchSnapshot;
  running: boolean;
  queued?: QueuedPrompt[];
  plugins: PluginSnapshot[];
  runtime: PluginRuntime;
  onSend: (text: string, context: ContextDocument[], images: PromptImage[]) => Promise<void>;
  onSteer: (text: string, context: ContextDocument[], images: PromptImage[]) => Promise<void>;
  onEdit: (original: string, text: string) => Promise<void>;
  onAbort: () => Promise<void>;
  onRefresh: () => Promise<void>;
}) {
  const { t, locale } = useI18n();
  const [text, setText] = useState(initialText);
  const draftChangeRef = useRef(onDraftChange);
  draftChangeRef.current = onDraftChange;
  const changeText = (next: string) => {
    setText(next);
    onDraftChange(next);
  };
  const [modelOpen, setModelOpen] = useState(false);
  const [thinkingOpen, setThinkingOpen] = useState(false);
  const [modelQuery, setModelQuery] = useState("");
  const [modelProvider, setModelProvider] = useState<string>("all");
  const [thinking, setThinking] = useState<{ level: string; levels: string[] }>();
  const [attachOpen, setAttachOpen] = useState(false);
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [images, setImages] = useState<ComposerImage[]>([]);
  const [imagePreview, setImagePreview] = useState<number | null>(null);
  const [files, setFiles] = useState<ComposerFile[]>([]);
  const [editOf, setEditOf] = useState<string>();
  const [dragging, setDragging] = useState(false);
  const [mention, setMention] = useState<{ start: number; query: string }>();
  const [slash, setSlash] = useState<{ query: string }>();
  /** A skill / prompt / extension waiting for the message body. */
  const [slashToken, setSlashToken] = useState<SlashItem>();
  const tokenRef = useRef<HTMLSpanElement>(null);
  const [tokenIndent, setTokenIndent] = useState(0);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [activeSuggestion, setActiveSuggestion] = useState(0);
  const [activeCommand, setActiveCommand] = useState(0);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const imageInput = useRef<HTMLInputElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const attachBox = useRef<HTMLDivElement>(null);
  const modelBox = useRef<HTMLDivElement>(null);
  const thinkingBox = useRef<HTMLDivElement>(null);
  const addFilesRef = useRef<(incoming: File[]) => void>(() => {});
  const providers = useRef<LoadedContextProvider[]>([]);
  // `snapshot.activeModel` is the engine's view of the selection: id plus provider,
  // no display name. The full row lives in `snapshot.models`, so join on both to
  // recover it, then let `modelLabel` decide what to print (it also looks the same
  // model up under other providers when this one publishes no display name).
  const activeModelRaw = snapshot.activeModel ?? snapshot.models.find((model) => model.active);
  const activeModelRow = activeModelRaw
    ? (snapshot.models.find(
        (model) =>
          model.id === activeModelRaw.id && model.provider === activeModelRaw.provider,
      ) ?? activeModelRaw)
    : undefined;
  const activeLabel = modelLabel(activeModelRow, snapshot.models);
  const activeModel = activeModelRow
    ? { ...activeModelRow, label: activeLabel ?? activeModelRow.id }
    : undefined;
  const providersList = Array.from(new Set(snapshot.models.map((model) => model.provider)));
  const visibleModels = snapshot.models.filter((model) => {
    if (modelProvider !== "all" && model.provider !== modelProvider) return false;
    const query = modelQuery.trim().toLowerCase();
    if (!query) return true;
    return `${model.name} ${model.provider} ${model.id}`.toLowerCase().includes(query);
  });

  useEffect(() => {
    const node = textarea.current;
    if (!node) return;
    node.style.height = "0px";
    node.style.height = `${Math.min(node.scrollHeight, 220)}px`;
  }, [text]);

  useEffect(() => {
    if (!modelOpen && !attachOpen && !thinkingOpen) return;
    const close = (event: MouseEvent) => {
      const target = event.target as Node;
      if (!modelBox.current?.contains(target)) setModelOpen(false);
      if (!attachBox.current?.contains(target)) setAttachOpen(false);
      if (!thinkingBox.current?.contains(target)) setThinkingOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [modelOpen, attachOpen, thinkingOpen]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setModelOpen(false);
      setAttachOpen(false);
      setThinkingOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    let cancelled = false;
    void invoke<{ thinkingLevel: string; thinkingLevels: string[] }>("agent:context")
      .then((info) => {
        if (!cancelled) {
          setThinking({ level: info.thinkingLevel, levels: info.thinkingLevels ?? [] });
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [snapshot.activeSessionId]);

  useEffect(() => {
    const onContext = (event: Event) => {
      const detail = (event as CustomEvent<{ thinkingLevel?: string; thinkingLevels?: string[] }>)
        .detail;
      if (!detail?.thinkingLevel) return;
      setThinking({ level: detail.thinkingLevel, levels: detail.thinkingLevels ?? [] });
    };
    window.addEventListener("workbench:agent-context", onContext);
    return () => window.removeEventListener("workbench:agent-context", onContext);
  }, []);

  useEffect(() => {
    if (!modelOpen) return;
    let cancelled = false;
    void invoke<{ thinkingLevel: string; thinkingLevels: string[] }>("agent:context")
      .then((info) => {
        if (!cancelled) {
          setThinking({ level: info.thinkingLevel, levels: info.thinkingLevels ?? [] });
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [modelOpen]);

  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      if (event.target === textarea.current) return;
      const filesToAdd: File[] = [];
      for (const item of Array.from(event.clipboardData?.items ?? [])) {
        if (item.kind !== "file") continue;
        const file = item.getAsFile();
        if (file) filesToAdd.push(file);
      }
      if (filesToAdd.length === 0) return;
      event.preventDefault();
      addFilesRef.current(filesToAdd);
    };
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, []);

  useEffect(() => {
    const appendDraft = (detail: { text: string }) => {
      setText((current) => {
        const next = current.trim()
          ? `${current.replace(/\s+$/, "")}\n\n${detail.text}`
          : detail.text;
        draftChangeRef.current(next);
        return next;
      });
      requestAnimationFrame(() => {
        const node = textarea.current;
        if (!node) return;
        node.focus();
        node.setSelectionRange(node.value.length, node.value.length);
      });
    };
    const applyDraft = (event: Event) => {
      const detail = (
        event as CustomEvent<{ text?: string; editOf?: string; append?: boolean }>
      ).detail;
      if (typeof detail?.text !== "string") return;
      if (detail.append) {
        appendDraft({ text: detail.text });
        return;
      }
      const value = detail.text;
      changeText(value);
      setEditOf(typeof detail.editOf === "string" ? detail.editOf : undefined);
      if (detail.editOf) {
        setAttachments([]);
        setImages([]);
        setFiles([]);
        setSlashToken(undefined);
      }
      requestAnimationFrame(() => {
        const node = textarea.current;
        if (!node) return;
        node.focus();
        node.setSelectionRange(value.length, value.length);
      });
    };
    window.addEventListener("workbench:composer-draft", applyDraft);
    return () => window.removeEventListener("workbench:composer-draft", applyDraft);
  }, []);

  const mentionOpen = mention !== undefined;
  const slashMenu = slash !== undefined && !mentionOpen;
  const slashQuery = (slash?.query ?? "").toLowerCase();
  const slashItems = slashMenu
    ? buildSlashItems(snapshot.commands, snapshot.piCommands, slashQuery)
    : [];

  // The chip sits on the first line of the text; measure it so the textarea's
  // text-indent reserves exactly that space while wrapped lines start at 0.
  useLayoutEffect(() => {
    setTokenIndent(slashToken ? (tokenRef.current?.offsetWidth ?? 0) + 7 : 0);
  }, [slashToken]);

  useEffect(() => {
    if (!mentionOpen) {
      setSuggestions([]);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      const loaded = await runtime.loadContextProviders(plugins);
      providers.current = loaded;
      const results = await Promise.all(
        loaded.map(async (entry) => {
          try {
            const found = await entry.provider.search(mention?.query ?? "");
            return found.map((suggestion) => ({
              ...suggestion,
              key: `${entry.id}:${suggestion.id}`,
              providerId: entry.id,
              providerTitle: entry.title,
            }));
          } catch (error) {
            console.error(`[context-search:${entry.id}]`, error);
            return [];
          }
        }),
      );
      if (cancelled) return;
      setSuggestions(results.flat().slice(0, 12));
      setActiveSuggestion(0);
    }, 120);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [mentionOpen, mention?.query, plugins, runtime]);

  const syncMention = (value: string) => {
    const caret = textarea.current?.selectionStart ?? value.length;
    setMention(findMention(value, caret));
    setSlash(findSlash(value, caret));
    setActiveCommand(0);
  };

  const runCommand = async (commandId: string, args?: string) => {
    changeText("");
    setSlash(undefined);
    try {
      await invoke("commands:invoke", commandId, args);
      await onRefresh();
    } catch (error) {
      changeText(args ? `/${commandId} ${args}` : `/${commandId}`);
      await onRefresh();
      throw error;
    }
  };

  const runSlashItem = async (item: SlashItem, args?: string) => {
    if (item.commandId) {
      await runCommand(item.commandId, args);
      return;
    }
    switch (item.local) {
      case "model": {
        changeText("");
        setSlash(undefined);
        if (!args) {
          setModelOpen(true);
          setThinkingOpen(false);
          return;
        }
        const slashIndex = args.indexOf("/");
        if (slashIndex === -1) {
          await invoke("ui:toast", t("slash.modelUsage"), "warning");
          return;
        }
        await selectModel(args.slice(0, slashIndex), args.slice(slashIndex + 1));
        return;
      }
      case "thinking": {
        changeText("");
        setSlash(undefined);
        if (args) await setThinkingLevel(args);
        else {
          setThinkingOpen(true);
          setModelOpen(false);
        }
        return;
      }
      case "export": {
        changeText("");
        setSlash(undefined);
        if (!snapshot.activeSessionId) {
          await invoke("ui:toast", t("composer.unknownCommand", { command: item.name }), "warning");
          return;
        }
        const file = await invoke<string>("sessions:export", snapshot.activeSessionId);
        await invoke("ui:toast", t("slash.exported", { path: file }), "success");
        return;
      }
      case "rename": {
        changeText("");
        setSlash(undefined);
        if (!args || !snapshot.activeSessionId) {
          await invoke("ui:toast", t("slash.renameUsage"), "warning");
          return;
        }
        await invoke("sessions:rename", snapshot.activeSessionId, args);
        await onRefresh();
        return;
      }
      case "session": {
        changeText("");
        setSlash(undefined);
        const info = await invoke<{
          tokens: number | null;
          contextWindow: number;
        }>("agent:context");
        await invoke(
          "ui:toast",
          t("slash.sessionInfo", {
            name: snapshot.sessions.find((entry) => entry.active)?.name ?? t("chat.emptyPrompt"),
            tokens: info.tokens === null ? "—" : Math.round(info.tokens).toLocaleString(),
            window: Math.round(info.contextWindow).toLocaleString(),
          }),
        );
        return;
      }
      default:
        break;
    }
    changeText("");
    setSlash(undefined);
    await onSend(`/${item.name}${args ? ` ${args}` : ""}`, [], []);
  };

  const submitSlash = async () => {
    const { command, args } = splitSlash(text);
    const match = slashMenu ? slashItems[activeCommand] : undefined;
    if (match && (!command || match.name === command)) {
      await runSlashItem(match, args);
      return;
    }
    const exact = buildSlashItems(snapshot.commands, snapshot.piCommands, command).find(
      (entry) => entry.name === command,
    );
    if (exact) {
      await runSlashItem(exact, args);
      return;
    }
    await invoke("ui:toast", t("composer.unknownCommand", { command }), "warning");
  };

  /**
   * Menu selection never fires a message directly. Workbench commands and Pi
   * state actions run right away; skill / prompt / extension entries become a
   * chip so the user can add the body text before sending.
   */
  const pickSlashItem = (item: SlashItem) => {
    if (!isComposerTokenKind(item.kind)) {
      void runSlashItem(item, splitSlash(text).args).catch((error) =>
        invoke("ui:toast", error instanceof Error ? error.message : String(error), "error"),
      );
      return;
    }
    setSlashToken(item);
    changeText("");
    setSlash(undefined);
    requestAnimationFrame(() => textarea.current?.focus());
  };

  const pick = (suggestion: Suggestion) => {
    const caret = textarea.current?.selectionStart ?? text.length;
    const start = mention?.start ?? caret;
    changeText(removeMention(text, start, caret).replace(/\s+$/, ""));
    setAttachments((current) =>
      current.some((item) => item.providerId === suggestion.providerId && item.id === suggestion.id)
        ? current
        : [
            ...current,
            {
              providerId: suggestion.providerId,
              providerTitle: suggestion.providerTitle,
              id: suggestion.id,
              label: suggestion.label,
              detail: suggestion.detail,
              kind: suggestion.kind,
            },
          ],
    );
    setMention(undefined);
    requestAnimationFrame(() => textarea.current?.focus());
  };

  const resolveAttachments = async (): Promise<ContextDocument[]> => {
    if (attachments.length === 0) return [];
    if (providers.current.length === 0) {
      providers.current = await runtime.loadContextProviders(plugins);
    }
    const resolved = await Promise.all(
      attachments.map(async (attachment) => {
        const entry = providers.current.find((item) => item.id === attachment.providerId);
        if (!entry) return undefined;
        try {
          const document = await entry.provider.resolve(attachment.id);
          return document.text ? { label: document.label || attachment.label, text: document.text } : undefined;
        } catch (error) {
          console.error(`[context-resolve:${attachment.id}]`, error);
          return undefined;
        }
      }),
    );
    return resolved.filter((document): document is ContextDocument => document !== undefined);
  };

  const send = async (mode: "queue" | "steer" = "queue") => {
    const value = text.trim();
    if (!value && images.length === 0 && !slashToken) return;
    if (!slashToken && value.startsWith("/")) {
      await submitSlash();
      return;
    }
    const token = slashToken;
    const payload = token ? `/${token.name}${value ? ` ${value}` : ""}` : value;
    if (editOf) {
      changeText("");
      try {
        await onEdit(editOf, payload);
        setEditOf(undefined);
        setSlashToken(undefined);
      } catch (error) {
        changeText(value);
        await invoke(
          "ui:toast",
          error instanceof Error ? error.message : String(error),
          "error",
        );
      }
      return;
    }
    const pending = { attachments, images, files };
    changeText("");
    // The prompt is in flight once onSend is called; clear the chip and
    // attachment row now instead of waiting for the whole turn to finish.
    setSlashToken(undefined);
    setAttachments([]);
    setImages([]);
    setFiles([]);
    try {
      const context = await resolveAttachments();
      const fileContext = files.map((file) => ({ label: file.name, text: file.text }));
      const deliver = mode === "steer" && running ? onSteer : onSend;
      await deliver(
        payload,
        [...context, ...fileContext],
        images.map(({ id: _id, preview: _preview, ...image }) => image),
      );
    } catch {
      changeText(value);
      setSlashToken(token);
      setAttachments(pending.attachments);
      setImages(pending.images);
      setFiles(pending.files);
    }
  };

  const [steering, setSteering] = useState<string>();
  const [dragId, setDragId] = useState<string>();
  const [dropIndex, setDropIndex] = useState<number>();

  /** Delivers a queued prompt into the running turn instead of waiting. */
  const steerQueued = async (item: QueuedPrompt) => {
    setSteering(item.id);
    try {
      await onSteer(item.text, [], item.images);
      await invoke("agent:cancelQueued", item.id);
    } catch (error) {
      await invoke("ui:toast", error instanceof Error ? error.message : String(error), "error");
    } finally {
      setSteering(undefined);
    }
  };

  /** Pulls a queued prompt back into the composer for editing. */
  const editQueued = async (item: QueuedPrompt) => {
    await invoke("agent:cancelQueued", item.id);
    changeText(item.text);
    textarea.current?.focus();
  };

  /**
   * Accepts whatever was pasted or dropped, re-encoding each image.
   *
   * Two things changed from the original:
   *
   * - The filter is `looksLikeImage`, not a MIME whitelist. A clipboard entry
   *   from Raycast arrives with an empty `type`, and the old check dropped it
   *   silently — the image just never appeared.
   * - Each image goes through `prepareImage`, which caps the long side at 2048
   *   and re-encodes as JPEG. That is what makes the size limit stop mattering:
   *   a 10 MB retina screenshot lands at about 1.5 MB.
   */
  const addImageFiles = async (incoming: File[]) => {
    const candidates = incoming.filter((file) => looksLikeImage(file));
    if (candidates.length < incoming.length) {
      void invoke("ui:toast", t("composer.imageTypes"), "warning");
    }
    const room = MAX_IMAGES - images.length;
    if (candidates.length > room) {
      void invoke("ui:toast", t("composer.tooManyImages", { count: MAX_IMAGES }), "warning");
    }
    for (const file of candidates.slice(0, Math.max(0, room))) {
      const prepared = await prepareImage(file).catch(() => undefined);
      if (!prepared) {
        void invoke("ui:toast", t("composer.imageUnreadable"), "warning");
        continue;
      }
      if (prepared.bytes > MAX_IMAGE_BYTES) {
        void invoke("ui:toast", t("composer.imageTooLarge"), "warning");
        continue;
      }
      setImages((current) =>
        current.length >= MAX_IMAGES
          ? current
          : [
              ...current,
              {
                id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
                name: file.name || "pasted-image",
                mimeType: prepared.mimeType,
                preview: prepared.preview,
                data: prepared.data,
              },
            ],
      );
    }
  };

  const addTextFiles = async (incoming: File[]) => {
    const accepted = incoming.filter(
      (file) => isTextFile(file) && file.size <= MAX_FILE_BYTES,
    );
    if (accepted.length < incoming.length) {
      void invoke(
        "ui:toast",
        t("composer.fileTooLarge", { kb: Math.round(MAX_FILE_BYTES / 1024) }),
        "warning",
      );
    }
    for (const file of accepted) {
      const content = await file.text();
      setFiles((current) => {
        if (current.length >= MAX_FILES || current.some((item) => item.name === file.name)) {
          return current;
        }
        return [
          ...current,
          {
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
            name: file.name || "pasted-text.txt",
            text: content,
            bytes: file.size,
          },
        ];
      });
    }
  };

  const addFiles = (incoming: File[]) => {
    // Same predicate as the paste path. Using the MIME whitelist here meant a
    // dropped file with no type was classified as "unsupported" while the very
    // same bytes pasted into the box went through.
    const imageFiles = incoming.filter((file) => looksLikeImage(file));
    const textFiles = incoming.filter(
      (file) => !looksLikeImage(file) && isTextFile(file),
    );
    const unsupported = incoming.length - imageFiles.length - textFiles.length;
    if (unsupported > 0) {
      void invoke(
        "ui:toast",
        "Unsupported attachment. Add images or text-based files.",
        "warning",
      );
    }
    if (imageFiles.length > 0) void addImageFiles(imageFiles);
    if (textFiles.length > 0) void addTextFiles(textFiles);
  };
  addFilesRef.current = addFiles;

  const selectModel = async (provider: string, id: string) => {
    setModelOpen(false);
    setModelQuery("");
    try {
      await invoke("agent:setModel", provider, id);
    } catch (error) {
      await invoke("ui:toast", error instanceof Error ? error.message : String(error), "error");
      return;
    }
    try {
      const info = await invoke<{ thinkingLevel: string; thinkingLevels: string[] }>(
        "agent:context",
      );
      setThinking({ level: info.thinkingLevel, levels: info.thinkingLevels ?? [] });
    } catch {
      // Model metadata is optional; the picker still closes cleanly.
    }
    await onRefresh();
  };

  const setThinkingLevel = async (level: string) => {
    setThinkingOpen(false);
    try {
      await invoke("agent:thinking", level);
      setThinking((current) => (current ? { ...current, level } : current));
    } catch (error) {
      void invoke("ui:toast", error instanceof Error ? error.message : String(error), "error");
    }
  };

  return (
    <div className="composer-wrap">
      {/*
        输入框上方的「能力条」。

        **由宿主统一渲染，不是插件插槽。** 插件只提供 manifest 里的
        `contributes.workbench`（chip / title / examples），界面长什么样由这里
        决定 —— 十个插件各自的卡片堆起来就是灾难，实测过：五张卡占掉 484px，
        是 940px 视口的一半。

        收起时一行词（有钩子、不占地），点开只展开那一个。
      */}
      <WorkbenchBar plugins={plugins} />
      {queued.length > 0 ? (
        <div className="composer-stack" data-testid="composer-queue">
          <div className="composer-stack-list">
          {queued.map((item, index) => {
            const dragging = dragId === item.id;
            const from = dragId ? queued.findIndex((entry) => entry.id === dragId) : -1;
            /**
             * Live displacement while dragging.
             *
             * Rows slide by one slot toward the gap the dragged row would leave,
             * so the drop position is visible before releasing instead of the
             * list jumping after it. Without this the only feedback was a 2px
             * accent line, which read as "nothing happened" until the reorder
             * landed and the rows appeared to overlap.
             */
            let shift = 0;
            if (from !== -1 && !dragging && dropIndex !== undefined && dropIndex !== from) {
              if (from < dropIndex && index > from && index <= dropIndex) shift = -1;
              else if (from > dropIndex && index >= dropIndex && index < from) shift = 1;
            }
            return (
            <div
              className={`composer-stack-row${dragging ? " dragging" : ""}`}
              style={shift ? { transform: `translateY(${shift * 100}%)` } : undefined}
              data-shifting={shift || undefined}
              data-testid="queued-message"
              data-id={item.id}
              key={item.id}
              onDragOver={(event) => {
                if (!dragId) return;
                event.preventDefault();
                event.dataTransfer.dropEffect = "move";
                if (dropIndex !== index) setDropIndex(index);
              }}
              onDrop={(event) => {
                if (!dragId) return;
                event.preventDefault();
                /**
                 * `queue.move` removes the row before inserting it, so an
                 * insertion index taken from the on-screen order is one too
                 * high once the row came from above the target. Dropping the
                 * top row onto the third must land at 2, not 3.
                 */
                const from = queued.findIndex((entry) => entry.id === dragId);
                const target = from !== -1 && from < index ? index - 1 : index;
                void invoke("agent:reorderQueued", dragId, target);
                setDragId(undefined);
                setDropIndex(undefined);
              }}
            >
              <span
                className="composer-stack-handle"
                role="img"
                aria-label={t("composer.reorderHint")}
                title={t("composer.reorderHint")}
                draggable
                onDragStart={(event) => {
                  setDragId(item.id);
                  event.dataTransfer.effectAllowed = "move";
                  event.dataTransfer.setData("text/plain", item.id);
                }}
                onDragEnd={() => {
                  setDragId(undefined);
                  setDropIndex(undefined);
                }}
              >
                <ListEnd className="stack-handle-rest" size={14} />
                <GripVertical className="stack-handle-hover" size={14} />
              </span>
              {item.images.length > 0 ? (
                <img
                  className="composer-stack-thumb"
                  src={`data:${item.images[0].mimeType};base64,${item.images[0].data}`}
                  alt=""
                />
              ) : null}
              <span className="composer-stack-text" title={item.text}>
                {item.text}
              </span>
              {item.images.length > 1 ? (
                <span className="composer-stack-more">+{item.images.length - 1}</span>
              ) : null}
              <span className="composer-stack-actions">
                <button
                  type="button"
                  className="stack-action"
                  data-testid="queue-steer"
                  disabled={steering === item.id}
                  onClick={() => void steerQueued(item)}
                >
                  {steering === item.id ? (
                    <Loader2 className="spin" size={12} />
                  ) : (
                    <CornerDownRight size={12} />
                  )}
                  <span>{t("composer.steer")}</span>
                </button>
                <button
                  type="button"
                  className="stack-icon"
                  data-testid="queue-edit"
                  title={t("composer.editQueued")}
                  aria-label={t("composer.editQueued")}
                  onClick={() => void editQueued(item)}
                >
                  <Pencil size={12} />
                </button>
                <button
                  type="button"
                  className="stack-icon"
                  data-testid="queue-cancel"
                  title={t("chat.removeQueued")}
                  aria-label={t("chat.removeQueued")}
                  onClick={() => void invoke("agent:cancelQueued", item.id)}
                >
                  <Trash2 size={13} />
                </button>
              </span>
            </div>
            );
          })}
          </div>
        </div>
      ) : null}
      <div
        className={`composer${running ? " running" : ""}${dragging ? " dragging" : ""}`}
        onDragOver={(event) => {
          if (!event.dataTransfer.types.includes("Files")) return;
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          if (!event.dataTransfer.types.includes("Files")) return;
          event.preventDefault();
          setDragging(false);
          addFiles(Array.from(event.dataTransfer.files));
        }}
      >
        {mentionOpen ? (
          <div className="composer-menu" data-testid="context-menu">
            <div className="composer-menu-head">{t("composer.attachContext")}</div>
            {suggestions.length === 0 ? (
              <div className="composer-menu-empty">{t("composer.noContextResults")}</div>
            ) : (
              suggestions.map((suggestion, index) => (
                <button
                  type="button"
                  key={suggestion.key}
                  data-testid="context-option"
                  className={`composer-menu-item${index === activeSuggestion ? " active" : ""}`}
                  onMouseEnter={() => setActiveSuggestion(index)}
                  onClick={() => pick(suggestion)}
                >
                  <ContextGlyph id={suggestion.id} kind={suggestion.kind} size={13} />
                  <span className="composer-menu-label">{suggestion.label}</span>
                  {suggestion.detail && suggestion.detail !== suggestion.label ? (
                    <span className="composer-menu-detail">{suggestion.detail}</span>
                  ) : null}
                </button>
              ))
            )}
          </div>
        ) : null}
        {slashMenu ? (
          <div className="composer-menu" data-testid="command-menu">
            {slashItems.length === 0 ? (
              <div className="composer-menu-empty">{t("composer.noCommand")}</div>
            ) : (
              slashItems.map((item, index) => (
                <Fragment key={item.key}>
                  {index === 0 || slashItems[index - 1]?.kind !== item.kind ? (
                    <div className="composer-menu-group">{t(SLASH_GROUP_KEY[item.kind])}</div>
                  ) : null}
                  <button
                    type="button"
                    data-testid="command-option"
                    data-kind={item.kind}
                    className={`composer-menu-item${index === activeCommand ? " active" : ""}`}
                    onMouseEnter={() => setActiveCommand(index)}
                    onClick={() => pickSlashItem(item)}
                  >
                    <SlashIcon kind={item.kind} />
                    <span className="composer-menu-label">{item.label}</span>
                    {item.description ? (
                      <span className="composer-menu-desc">{item.description}</span>
                    ) : null}
                    {item.detail ? (
                      <span className="composer-menu-detail">{item.detail}</span>
                    ) : null}
                  </button>
                </Fragment>
              ))
            )}
          </div>
        ) : null}
        {attachments.length > 0 ? (
          <div className="composer-attachments" data-testid="context-chips">
            {attachments.map((attachment) => (
              <span
                className="composer-attachment"
                key={`${attachment.providerId}:${attachment.id}`}
                data-testid="context-chip"
                title={attachment.detail ?? attachment.label}
              >
                <ContextGlyph id={attachment.id} kind={attachment.kind} size={11} />
                <span>{attachment.label}</span>
                <button
                  type="button"
                  aria-label={t("composer.remove", { name: attachment.label })}
                  onClick={() =>
                    setAttachments((current) =>
                      current.filter(
                        (item) =>
                          item.providerId !== attachment.providerId || item.id !== attachment.id,
                      ),
                    )
                  }
                >
                  <X size={11} />
                </button>
              </span>
            ))}
          </div>
        ) : null}
        {images.length > 0 ? (
          <div className="composer-images" data-testid="image-chips">
            {images.map((image, index) => (
              <div className="composer-image" key={image.id} data-testid="image-chip">
                <button
                  type="button"
                  className="composer-image-open"
                  title={t("chat.previewImage")}
                  aria-label={t("chat.previewImage")}
                  onClick={() => setImagePreview(index)}
                >
                  <img
                    src={image.preview}
                    alt={image.name ?? t("chat.attachedImage")}
                  />
                </button>
                <button
                  type="button"
                  className="composer-image-remove"
                  aria-label={t("composer.remove", {
                    name: image.name ?? t("chat.attachedImage"),
                  })}
                  onClick={() =>
                    setImages((current) => current.filter((item) => item.id !== image.id))
                  }
                >
                  <X size={11} />
                </button>
              </div>
            ))}
          </div>
        ) : null}
        {imagePreview !== null && images[imagePreview] ? (
          <ImageLightbox
            items={images.map((image) => ({
              key: image.id,
              name: image.name ?? t("chat.attachedImage"),
              src: image.preview,
            }))}
            index={imagePreview}
            onIndex={setImagePreview}
            onClose={() => setImagePreview(null)}
          />
        ) : null}
        {files.length > 0 ? (
          <div className="composer-attachments" data-testid="file-chips">
            {files.map((file) => (
              <span
                className="composer-attachment"
                key={file.id}
                data-testid="file-chip"
                title={t("composer.inlined", {
                  name: file.name,
                  kb: Math.max(1, Math.round(file.bytes / 1024)),
                })}
              >
                <FileText size={11} />
                <span>{file.name}</span>
                <button
                  type="button"
                  aria-label={t("composer.remove", { name: file.name })}
                  onClick={() => setFiles((current) => current.filter((item) => item.id !== file.id))}
                >
                  <X size={11} />
                </button>
              </span>
            ))}
          </div>
        ) : null}
        {editOf ? (
          <div className="composer-edit" data-testid="composer-edit">
            <Pencil size={11} />
            <span>{t("composer.editing")}</span>
            <button
              type="button"
              data-testid="composer-edit-cancel"
              aria-label={t("composer.cancelEditing")}
              title={t("composer.cancelEditing")}
              onClick={() => {
                setEditOf(undefined);
                changeText("");
              }}
            >
              <X size={11} />
            </button>
          </div>
        ) : null}
        <div className="composer-body">
          {slashToken ? (
            <span
              ref={tokenRef}
              className={`composer-token kind-${slashToken.kind}`}
              data-testid="slash-token"
              data-kind={slashToken.kind}
              title={slashToken.description ?? slashToken.label}
            >
              <SlashIcon kind={slashToken.kind} />
              <span className="composer-token-name">{slashLabel(slashToken.name)}</span>
              <button
                type="button"
                aria-label={t("composer.removeToken", { name: slashToken.name })}
                title={t("composer.removeToken", { name: slashToken.name })}
                onClick={() => {
                  setSlashToken(undefined);
                  requestAnimationFrame(() => textarea.current?.focus());
                }}
              >
                <X size={11} />
              </button>
            </span>
          ) : null}
          <textarea
            ref={textarea}
            value={text}
            rows={1}
            placeholder={t("composer.placeholder")}
            spellCheck={false}
            data-testid="composer-input"
            style={slashToken ? { textIndent: tokenIndent } : undefined}
            onChange={(event) => {
              changeText(event.target.value);
              syncMention(event.target.value);
            }}
            onClick={() => syncMention(text)}
            onPaste={(event) => {
              const pasted = Array.from(event.clipboardData.files);
              if (pasted.length === 0) {
                for (const item of Array.from(event.clipboardData.items)) {
                  if (item.kind !== "file") continue;
                  const file = item.getAsFile();
                  if (file) pasted.push(file);
                }
              }
              if (pasted.length === 0) return;
              event.preventDefault();
              addFiles(pasted);
            }}
            onKeyDown={(event) => {
              if (slashMenu && slashItems.length > 0) {
                if (event.key === "ArrowDown") {
                  event.preventDefault();
                  setActiveCommand((index) => (index + 1) % slashItems.length);
                  return;
                }
                if (event.key === "ArrowUp") {
                  event.preventDefault();
                  setActiveCommand((index) => (index - 1 + slashItems.length) % slashItems.length);
                  return;
                }
                if (event.key === "Tab") {
                  event.preventDefault();
                  pickSlashItem(slashItems[activeCommand]);
                  return;
                }
                if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  pickSlashItem(slashItems[activeCommand]);
                  return;
                }
              }
              if (mentionOpen && suggestions.length > 0) {
                if (event.key === "ArrowDown") {
                  event.preventDefault();
                  setActiveSuggestion((index) => (index + 1) % suggestions.length);
                  return;
                }
                if (event.key === "ArrowUp") {
                  event.preventDefault();
                  setActiveSuggestion(
                    (index) => (index - 1 + suggestions.length) % suggestions.length,
                  );
                  return;
                }
                if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  pick(suggestions[activeSuggestion]);
                  return;
                }
              }
              if (event.key === "Escape" && mentionOpen) {
                event.preventDefault();
                setMention(undefined);
                return;
              }
              if (event.key === "Escape" && slashMenu) {
                event.preventDefault();
                setSlash(undefined);
                return;
              }
              if (event.key === "Escape" && slashToken) {
                event.preventDefault();
                setSlashToken(undefined);
                return;
              }
              if (event.key === "Backspace" && text.length === 0 && slashToken) {
                event.preventDefault();
                setSlashToken(undefined);
                return;
              }
              if (
                event.key === "Backspace" &&
                text.length === 0 &&
                (attachments.length > 0 || images.length > 0)
              ) {
                event.preventDefault();
                if (images.length > 0) setImages((current) => current.slice(0, -1));
                else setAttachments((current) => current.slice(0, -1));
                return;
              }
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                if (!slashToken && text.startsWith("/")) {
                  event.preventDefault();
                  void submitSlash().catch((error) =>
                    invoke("ui:toast", error instanceof Error ? error.message : String(error), "error"),
                  );
                  return;
                }
                event.preventDefault();
                void send(event.metaKey || event.ctrlKey ? "steer" : "queue");
              }
            }}
          />
        </div>
        <div className="composer-tools">
          <div className="composer-tools-left">
            <div className="attach-picker" ref={attachBox}>
              <button
                type="button"
                className="composer-icon"
                data-testid="attach-button"
                title={t("composer.add")}
                aria-label={t("composer.add")}
                aria-expanded={attachOpen}
                onClick={() => {
                  setModelOpen(false);
                  setThinkingOpen(false);
                  setAttachOpen((value) => !value);
                }}
              >
                <Plus size={15} />
              </button>
              {attachOpen ? (
                <div className="attach-menu" data-testid="attach-menu" role="menu">
                  <button
                    type="button"
                    role="menuitem"
                    data-testid="attach-images"
                    onClick={() => {
                      setAttachOpen(false);
                      imageInput.current?.click();
                    }}
                  >
                    <Image size={14} />
                    <span className="attach-main">{t("composer.attach.images")}</span>
                    <span className="attach-hint">{t("composer.attach.imagesHint")}</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    data-testid="attach-files"
                    onClick={() => {
                      setAttachOpen(false);
                      fileInput.current?.click();
                    }}
                  >
                    <FileText size={14} />
                    <span className="attach-main">{t("composer.attach.files")}</span>
                    <span className="attach-hint">{t("composer.attach.filesHint")}</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    data-testid="attach-context"
                    onClick={() => {
                      setAttachOpen(false);
                      const next = text.length === 0 || text.endsWith(" ") ? `${text}@` : `${text} @`;
                      changeText(next);
                      syncMention(next);
                      requestAnimationFrame(() => {
                        const node = textarea.current;
                        if (!node) return;
                        node.focus();
                        node.setSelectionRange(next.length, next.length);
                      });
                    }}
                  >
                    <AtSign size={14} />
                    <span className="attach-main">{t("composer.attach.context")}</span>
                    <span className="attach-hint">{t("composer.attach.contextHint")}</span>
                  </button>
                </div>
              ) : null}
            </div>
            <input
              ref={imageInput}
              type="file"
              accept="image/png,image/jpeg,image/gif,image/webp"
              multiple
              hidden
              data-testid="image-input"
              onChange={(event) => {
                void addImageFiles(Array.from(event.target.files ?? []));
                event.target.value = "";
              }}
            />
            <input
              ref={fileInput}
              type="file"
              accept=".c,.cc,.conf,.cpp,.css,.csv,.env,.go,.h,.hpp,.html,.ini,.java,.js,.json,.jsx,.log,.md,.mjs,.py,.rb,.rs,.scss,.sh,.sql,.svg,.toml,.ts,.tsx,.txt,.xml,.yaml,.yml,.zsh,text/*,application/json"
              multiple
              hidden
              data-testid="file-input"
              onChange={(event) => {
                addFiles(Array.from(event.target.files ?? []));
                event.target.value = "";
              }}
            />
            <span className="context-chip" title={snapshot.cwd}>
              <Folder size={12} />
              <span>{snapshot.cwd.split("/").filter(Boolean).pop() ?? snapshot.cwd}</span>
            </span>
            <div className="model-picker" ref={modelBox}>
              <button
                type="button"
                className="model-button"
                data-testid="model-button"
                aria-expanded={modelOpen}
                onClick={() =>
                  setModelOpen((value) => {
                    if (!value) {
                      setModelQuery("");
                      setModelProvider("all");
                      setThinkingOpen(false);
                    }
                    return !value;
                  })
                }
              >
                <ProviderBrandMark provider={activeModel?.provider} name={activeModel?.name} size={12} />
                {/* Just the model: the button sits in a narrow row, and the full id
                    with its plan prefix pushed the label into an ellipsis. */}
                {/* The readable name, not the id. `splitModelId` only strips the
                    gateway's plan prefix, so `qwen-token-plan/deepseek-v4.1-flash-1017`
                    became `deepseek-v4.1-flash-1017` — worse than the picker, which
                    already shows "DeepSeek V4.1 Flash 1017" from display_name. */}
                <span title={activeModel?.id}>
                  {activeModel ? activeModel.label : t("composer.noModel")}
                </span>
                <ChevronDown size={11} />
              </button>
              {modelOpen ? (
                <div className="model-menu" data-testid="model-menu">
                  <div className="mp-body">
                    <div
                      className="mp-providers"
                      role="tablist"
                      aria-label={t("composer.providers")}
                    >
                      <button
                        type="button"
                        className={`mp-provider${modelProvider === "all" ? " active" : ""}`}
                        title={t("composer.allProviders")}
                        aria-label={t("composer.allProviders")}
                        onClick={() => setModelProvider("all")}
                      >
                        <Boxes size={14} />
                      </button>
                      {providersList.map((provider) => (
                        <button
                          type="button"
                          key={provider}
                          className={`mp-provider${modelProvider === provider ? " active" : ""}`}
                          title={providerLabel(provider)}
                          aria-label={providerLabel(provider)}
                          onClick={() => setModelProvider(provider)}
                        >
                          <ProviderBrandMark provider={provider} name={providerLabel(provider)} size={14} />
                        </button>
                      ))}
                    </div>
                    <div className="mp-main">
                      <label className="mp-search">
                        <Search size={13} />
                        <input
                          autoFocus
                          value={modelQuery}
                          data-testid="model-search"
                          placeholder={t("composer.searchModels")}
                          onChange={(event) => setModelQuery(event.target.value)}
                        />
                      </label>
                      <div className="mp-list">
                        {visibleModels.length === 0 ? (
                          // An empty list is a dead end: it says "no models" and offers
                          // nothing. Say why, and put the one action that fixes it in
                          // the panel where the search results would have been.
                          <div className="model-empty" data-testid="model-empty">
                            <span className="model-empty-title">{t("composer.noModelsTitle")}</span>
                            <span className="model-empty-hint">{t("composer.noModelsHint")}</span>
                            <button
                              type="button"
                              className="model-empty-action"
                              onClick={() => {
                                setModelOpen(false);
                                void invoke("commands:invoke", "providers.open");
                              }}
                            >
                              {t("composer.noModelsAction")}
                            </button>
                          </div>
                        ) : (
                          visibleModels.map((model) => {
                            // The source comes from `id`, the label from `name`.
                            // Splitting the name — the display label, which
                            // carries no slash — found no source at all, so every
                            // row printed the provider again; splitting the id
                            // alone would replace "DeepSeek V4.1 Flash 1017" with
                            // "deepseek-v4.1-flash-1017".
                            const { source } = splitModelId(model.id);
                            // The same helper the composer chip uses, so a gateway
                            // that appends its plan to the display name does not
                            // print it twice — once in the name, once in the
                            // provider column beside it.
                            const modelName = modelLabel(model, snapshot.models) ?? model.id;
                            return (
                            <button
                              type="button"
                              key={`${model.provider}:${model.id}`}
                              className={`mp-model${model.active ? " active" : ""}`}
                              data-testid="model-option"
                              onClick={() => void selectModel(model.provider, model.id)}
                            >
                              <span className="mp-model-main">
                                <ProviderBrandMark
                                  provider={model.provider}
                                  name={providerLabel(model.provider)}
                                  size={13}
                                />
                                <span className="mp-model-name">
                                  <span className="mp-model-label" title={model.id}>
                                    {modelName}
                                  </span>
                                  {model.input?.includes("image") || model.reasoning ? (
                                    <span className="mp-marks">
                                      {model.input?.includes("image") ? (
                                        <CapabilityMark name="vision" title={t("providers.vision")} />
                                      ) : null}
                                      {model.reasoning ? (
                                        <CapabilityMark name="reasoning" title={t("providers.reasoning")} />
                                      ) : null}
                                    </span>
                                  ) : null}
                                </span>
                                <span className="mp-model-meta">
                                  <span
                                    className="mp-model-provider"
                                    title={source ? `${providerLabel(model.provider)} · ${source}` : providerLabel(model.provider)}
                                  >
                                    {/* Both halves of the route: the provider the app talks to, then the
                                        upstream plan its id names. Showing only
                                        `qwen-token-plan` elided the `magpie` half,
                                        so two rows from different gateways serving
                                        the same plan looked identical; showing only
                                        `magpie` elided the plan, which is the one
                                        fact the row cannot carry anywhere else. */}
                                    {source ? `${model.provider}/${source}` : providerLabel(model.provider)}
                                  </span>
                                  {/* Same place the settings list puts it: the second
                                      line names where the model is served from, and
                                      the window sits at that line's right edge. The
                                      two lists now read the same way. */}
                                  {model.contextWindow ? (
                                    <span
                                      className="mp-model-context"
                                      title={t("composer.contextWindow", {
                                        count: model.contextWindow.toLocaleString(),
                                      })}
                                    >
                                      {formatTokenCount(model.contextWindow)}
                                    </span>
                                  ) : null}
                                </span>
                              </span>
                              <span className="mp-check-slot">
                                {model.active ? <Check size={13} /> : null}
                              </span>
                            </button>
                            );
                          })
                        )}
                      </div>
                    </div>
                    <div className="mp-side">
                      <div className="mp-side-head">
                        <span>{t("composer.thinking")}</span>
                        <span className="mp-side-model">
                          {activeModel?.label ?? t("composer.noModel")}
                        </span>
                      </div>
                      {thinking && thinking.levels.length > 0 ? (
                        <div className="mp-levels">
                          {thinking.levels.map((level) => (
                            <button
                              type="button"
                              key={level}
                              className={`mp-level${thinking.level === level ? " active" : ""}`}
                              data-level={level}
                              onClick={() => void setThinkingLevel(level)}
                            >
                              <span>{levelLabel(level, t)}</span>
                              {thinking.level === level ? <Check size={12} /> : null}
                            </button>
                          ))}
                        </div>
                      ) : (
                        <div className="mp-side-empty">
                          {t("composer.noLevels")}
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="mp-foot">
                    {/* The full route, not the display name: this strip has the room
                        (measured 546px against 151 used) and it is the one place a
                        reader can check exactly which endpoint a reply came from.
                        `magpie/qwen-token-plan/…` says both halves; the picker row
                        above already carries the readable name twice. */}
                    <span className="mp-foot-model">
                      {activeModel
                        ? `${activeModel.provider}/${activeModel.id}`
                        : t("composer.noModel")}
                    </span>
                    <span className="mp-foot-access">
                      <Unlock size={11} />
                      {t("composer.fullAccess")}
                    </span>
                  </div>
                </div>
              ) : null}
            </div>
            {thinking && thinking.levels.length > 0 ? (
              <div className="thinking-picker" ref={thinkingBox}>
                <button
                  type="button"
                  className="thinking-chip"
                  data-testid="thinking-chip"
                  data-level={thinking.level}
                  aria-expanded={thinkingOpen}
                  aria-label={t("composer.reasoning", {
                    level: levelLabel(thinking.level, t),
                  })}
                  onClick={() => {
                    setModelOpen(false);
                    setAttachOpen(false);
                    setThinkingOpen((value) => !value);
                  }}
                >
                  <Brain size={12} />
                  <span className="th-full">{levelLabel(thinking.level, t)}</span>
                  <span className="th-short">{levelShortLabel(thinking.level, t, locale)}</span>
                </button>
                {thinkingOpen ? (
                  <div
                    className="thinking-menu"
                    data-testid="thinking-menu"
                    role="menu"
                    aria-label={t("composer.thinking")}
                  >
                    <div className="thinking-menu-head">{t("composer.thinking")}</div>
                    {thinking.levels.map((level) => (
                      <button
                        type="button"
                        role="menuitemradio"
                        aria-checked={thinking.level === level}
                        key={level}
                        className={`thinking-option${thinking.level === level ? " active" : ""}`}
                        data-level={level}
                        onClick={() => void setThinkingLevel(level)}
                      >
                        <span>{levelLabel(level, t)}</span>
                        {thinking.level === level ? <Check size={12} /> : null}
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
            ) : null}
            <span
              className="access-chip"
              data-testid="access-chip"
            >
              <ShieldCheck size={11} />
              <span>{t("composer.fullAccess")}</span>
            </span>
            <Slot name="composer.actions" plugins={plugins} runtime={runtime} />
          </div>
          <div className="composer-tools-right">
            <span className="send-hint" data-testid="send-hint">
              {running ? t("composer.sendHint.running") : t("composer.sendHint.idle")}
            </span>
            {running ? (
              <button
                type="button"
                className="send-button stop"
                title={t("composer.stop")}
                aria-label={t("composer.stop")}
                onClick={() => void onAbort()}
              >
                <Square size={11} fill="currentColor" />
              </button>
            ) : (
              <button
                type="button"
                className="send-button"
                title={t("composer.send")}
                aria-label={t("composer.send")}
                disabled={!text.trim() && images.length === 0}
                onClick={() => void send()}
              >
                <ArrowUp size={14} />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
