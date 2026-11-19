import { useEffect, useRef, useState, type ReactNode } from "react";
import type { ChatBlockMatch, ChatBlockModule, ChatItem } from "@pi-workbench/plugin-api";
import { loadChatBlock } from "../chat-blocks";
import type { PluginRuntime } from "../plugin-runtime";
import { useI18n } from "../i18n";

/**
 * Mounts a plugin-contributed renderer for one conversation item. The host
 * element stays inside the message list, so a block inherits the same layout
 * width as a built-in card. If the module fails to load, the shell renders its
 * own fallback instead of losing the tool call entirely.
 *
 * A module that exports `update` keeps its DOM alive across streamed changes;
 * older modules are re-mounted so their existing mount-time logic still works.
 */
export function ChatBlockView({
  match,
  item,
  runtime,
  fallback,
}: {
  match: ChatBlockMatch;
  item: ChatItem;
  runtime: PluginRuntime;
  fallback: ReactNode;
}) {
  const host = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  // Blocks resolve their own strings at mount time, so a language switch has to
  // remount them; the renderer stays the same otherwise.
  const { locale } = useI18n();
  const mounted = useRef<
    | {
        module: ChatBlockModule;
        cleanup?: () => void;
        api: ReturnType<PluginRuntime["apiFor"]>;
      }
    | undefined
  >(undefined);
  const legacyKey = useRef("");
  const latest = useRef(item);
  latest.current = item;
  const lifecycle = item.kind === "tool" ? item.status : "static";
  const streamed = item.kind === "tool" && item.status === "running" ? item.output : "";
  const streamedArgs =
    item.kind === "tool" && item.status === "running" ? (item.argsText ?? "") : "";

  useEffect(() => {
    const element = host.current;
    if (!element) return;
    let disposed = false;
    element.replaceChildren();
    setFailed(false);
    mounted.current = undefined;

    void (async () => {
      try {
        const module = await loadChatBlock(match);
        if (disposed) return;
        if (typeof module.mount !== "function") {
          throw new Error("chat block entry must export mount(root, context)");
        }
        const api = runtime.apiFor(match.plugin, {
          id: match.contribution.id,
          title: match.contribution.block,
        });
        const result = module.mount(element, {
          item: latest.current,
          api,
        });
        mounted.current = {
          module,
          cleanup: typeof result === "function" ? result : undefined,
          api,
        };
        module.update?.(element, {
          item: latest.current,
          api,
        });
      } catch (cause) {
        if (disposed) return;
        console.error(`[chat-block:${match.contribution.id}]`, cause);
        setFailed(true);
      }
    })();

    return () => {
      disposed = true;
      try {
        mounted.current?.cleanup?.();
      } catch (cause) {
        console.error(`[chat-block:${match.contribution.id}] unmount failed`, cause);
      }
      mounted.current = undefined;
      element.replaceChildren();
    };
  }, [
    match.plugin.id,
    match.plugin.version,
    match.contribution.id,
    item.id,
    runtime,
    locale,
  ]);

  useEffect(() => {
    const instance = mounted.current;
    const element = host.current;
    if (!instance || !element) return;
    if (instance.module.update) {
      try {
        instance.module.update(element, { item, api: instance.api });
      } catch (cause) {
        console.error(`[chat-block:${match.contribution.id}] update failed`, cause);
      }
      return;
    }
    // Legacy blocks derive their DOM from the item at mount time. Re-mount on
    // streamed output or lifecycle changes so they keep their old behaviour.
    const key = `${lifecycle}:${streamed}:${streamedArgs}`;
    if (legacyKey.current === key) return;
    legacyKey.current = key;
    try {
      instance.cleanup?.();
    } catch (cause) {
      console.error(`[chat-block:${match.contribution.id}] unmount failed`, cause);
    }
    element.replaceChildren();
    try {
      const result = instance.module.mount(element, { item, api: instance.api });
      instance.cleanup = typeof result === "function" ? result : undefined;
    } catch (cause) {
      console.error(`[chat-block:${match.contribution.id}] re-mount failed`, cause);
      setFailed(true);
    }
  }, [item, lifecycle, streamed, streamedArgs, match.contribution.id]);

  if (failed) return <>{fallback}</>;
  return (
    <div
      className="chat-block"
      ref={host}
      data-chat-block={match.contribution.id}
      data-chat-block-plugin={match.plugin.id}
    />
  );
}
