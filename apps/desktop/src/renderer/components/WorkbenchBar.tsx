/**
 * 输入框上方的「能力条」。
 *
 * ## 它要同时满足三件互相打架的事
 *
 * 1. **有吸引力** —— 用户刚进来不知道能问什么，得让他一眼看到「哦这个能看地图」
 * 2. **不占地** —— 装了十个插件也不能把对话区挤没
 * 3. **不乱套** —— 每个插件自己画卡片的话，十种样式堆一起就是灾难
 *
 * ## 解法
 *
 * 收起时**一行可点的词**：`✨ 试试： 地图分析 · 连服务器 · 画图表`。
 * 词本身就是钩子 —— 「地图分析」四个字比「4 个能力可用」有用得多。
 *
 * 点一个词，**只展开那一个插件的详情**（说明 + 案例 + 接入），不是把所有卡片
 * 摊开让人自己找。
 *
 * 界面全部由这里画，插件只提供 `contributes.workbench` 里的数据。所以不管装
 * 多少插件，排列方式、字号、间距、展开行为都是一致的。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "../bridge";
import type { PluginSnapshot } from "@wanderpilot/plugin-api";
import { useT } from "../i18n";

/** 收起状态最多显示几个词，超出折成「+N」。 */
const MAX_CHIPS = 6;

interface WorkbenchEntry {
  pluginId: string;
  id: string;
  chip: string;
  title: string;
  blurb: string;
  tools?: number;
  accent?: string;
  examples: string[];
}

export function WorkbenchBar({ plugins }: { plugins: PluginSnapshot[] }) {
  const t = useT();
  const [openId, setOpenId] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [linked, setLinked] = useState<string[]>([]);
  const wrap = useRef<HTMLDivElement | null>(null);

  /*
   * 只收「启用且成功加载」的插件。
   *
   * 一个装坏了但声明了 workbench 的插件不该在能力条里出现 —— 用户点进去
   * 会发现什么都没有，比不显示更糟。
   */
  const entries = useMemo<WorkbenchEntry[]>(
    () =>
      plugins
        .filter((plugin) => plugin.enabled && plugin.status === "active")
        .map((plugin) => plugin.contributions.workbench)
        .filter((wb): wb is NonNullable<typeof wb> => Boolean(wb))
        .map((wb) => ({
          pluginId: "",
          id: wb.id,
          chip: wb.chip,
          title: wb.title,
          blurb: wb.blurb,
          tools: wb.tools,
          accent: wb.accent,
          examples: wb.examples ?? [],
        })),
    [plugins],
  );

  /** 查一次当前会话接入了哪些工作台。 */
  const refreshLinked = useCallback(() => {
    void invoke<string[]>("agent:toolkits")
      .then((list: string[]) => setLinked(list ?? []))
      .catch(() => setLinked([]));
  }, []);

  useEffect(() => {
    refreshLinked();
    // 别处改了接入状态（比如右侧面板的开关）也同步。
    const onChanged = () => refreshLinked();
    window.addEventListener("workbench:agent-toolkits", onChanged);
    return () => window.removeEventListener("workbench:agent-toolkits", onChanged);
  }, [refreshLinked]);

  /* 点外面收起。展开的卡片不该一直挂着。 */
  useEffect(() => {
    if (!openId && !showAll) return;
    const onDown = (event: MouseEvent) => {
      // 点外面同时收起详情和「+N」菜单 —— 两个都是临时状态。
      if (wrap.current?.contains(event.target as Node)) return;
      setOpenId(null);
      setShowAll(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpenId(null);
      setShowAll(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [openId, showAll]);

  const toggleLink = async (id: string) => {
    const current = await invoke<string[]>("agent:toolkits").catch((): string[] => []);
    const has = current.includes(id);
    const next = has ? current.filter((k: string) => k !== id) : [...current, id];
    await invoke("agent:set-toolkits", next);
    setLinked(next);
    window.dispatchEvent(new CustomEvent("workbench:agent-toolkits"));
  };

  const prefill = (text: string) => {
    // 预填，不发送 —— 用户还能改措辞，甚至改成完全不同的意图。
    window.dispatchEvent(new CustomEvent("workbench:composer-draft", { detail: { text } }));
    setOpenId(null);
  };

  if (entries.length === 0) return null;

  /*
   * 一行最多放 MAX_CHIPS 个词，其余收进「+N」的弹出菜单。
   *
   * 为什么不是横向滚动：输入框上方那一块是**文本编辑区**，横向手势天生属于
   * 光标/选区。装一条可以横滚的带子在那里，拖一下就变成选文字。
   *
   * 弹出菜单是纵向的，滚动手势不冲突，而且能容纳任意多个 —— 不用猜上限。
   */
  const shown = entries.slice(0, MAX_CHIPS);
  const rest = entries.slice(MAX_CHIPS);
  const active = entries.find((entry) => entry.id === openId) ?? null;

  return (
    <div className="wb-bar" ref={wrap}>
      {/*
        收起状态：一行词。
        这是唯一「常驻」的东西 —— 高度固定，装多少插件都不变。
      */}
      <div className="wb-chips">
        {/*
          收起态要「看起来像可以点的东西」。
          
          裸文字（`试试： 地图分析`）的问题是：它读起来像一句静态说明，
          没有任何「这里有条路」的暗示。所以给每个词一个胶囊外形 + 一个
          跟插件强调色一致的小点 —— 点本身就是「这是个入口」的最短表达。
        */}
        <span className="wb-lead">
          <span className="wb-lead-mark" aria-hidden="true">✦</span>
          {t("workbench.try")}
        </span>
        {shown.map((entry) => (
          <button
            key={entry.id}
            type="button"
            className={`wb-chip${openId === entry.id ? " is-open" : ""}${
              linked.includes(entry.id) ? " is-linked" : ""
            }`}
            data-accent={entry.accent ?? "blue"}
            onClick={() => setOpenId(openId === entry.id ? null : entry.id)}
            title={entry.blurb}
          >
            <span className="wb-chip-dot" aria-hidden="true" />
            {entry.chip}
          </button>
        ))}
        {rest.length > 0 ? (
          <div className="wb-more-wrap">
            <button
              type="button"
              className={`wb-chip wb-more${showAll ? " is-open" : ""}`}
              onClick={() => setShowAll((v) => !v)}
              title={t("workbench.more", { n: rest.length })}
            >
              +{rest.length}
            </button>
            {showAll ? (
              <div className="wb-more-menu" role="menu">
                {rest.map((entry) => (
                  <button
                    key={entry.id}
                    type="button"
                    role="menuitem"
                    className="wb-more-item"
                    onClick={() => {
                      setOpenId(entry.id);
                      setShowAll(false);
                    }}
                  >
                    <span className="wb-dot" data-accent={entry.accent ?? "blue"} />
                    <span className="wb-more-chip">{entry.chip}</span>
                    <span className="wb-more-title">{entry.title}</span>
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      {/*
        展开状态：只展开点中的那一个。
        不摊开所有卡片 —— 十个插件全摊开就是这次要修的那个问题。
      */}
      {active ? (
        <div className="wb-detail" data-accent={active.accent ?? "blue"}>
          <div className="wb-detail-head">
            <span className="wb-dot" />
            <span className="wb-detail-title">{active.title}</span>
            <span className="wb-detail-blurb">{active.blurb}</span>
            <span className="wb-gap" />
            {typeof active.tools === "number" ? (
              <span className="wb-detail-tools">{t("workbench.tools", { n: active.tools })}</span>
            ) : null}
            <button
              type="button"
              className={`wb-link${linked.includes(active.id) ? " is-on" : ""}`}
              onClick={() => void toggleLink(active.id)}
            >
              {linked.includes(active.id) ? t("workbench.linked") : t("workbench.link")}
            </button>
            <button
              type="button"
              className="wb-close"
              onClick={() => setOpenId(null)}
              aria-label={t("workbench.close")}
            >
              ×
            </button>
          </div>
          {active.examples.length > 0 ? (
            <div className="wb-examples">
              {active.examples.map((text) => (
                <button
                  key={text}
                  type="button"
                  className="wb-example"
                  onClick={() => prefill(text)}
                  title={t("workbench.prefillHint")}
                >
                  {text}
                </button>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}