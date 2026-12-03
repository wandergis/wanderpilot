/**
 * 输入框上方的「召唤 GIS」入口。
 *
 * ## 它解决什么问题
 *
 * 用户刚开一个新会话，不知道该问什么。这个条子在那种时刻给几个具体的
 * 起点：「按 category 分类着色」「找出没有咖啡店的街区」。点一下就把文字
 * 填进输入框 —— 不是直接执行，用户还能改。
 *
 * ## 它不是什么
 *
 * **不是接入工具的唯一入口。** 工具按会话挂载（右侧面板上的「接入 Agent」
 * 是那条路）。这里只是「发现」—— 让人知道有这个能力，并且有个顺手的起点。
 *
 * 所以这里的按钮做两件事：
 *
 * - 「接入」：把这个会话接上 GIS 工具（跟面板上那个开关等价）
 * - 「试试」：预填一句提示词
 *
 * 已经接入了就只显示「试试」—— 再点一次「接入」没有意义。
 *
 * ## 收起状态
 *
 * 默认收成一行小字。理由：它不是主入口，不该在每次新会话里占三行高度。
 * 用户第一次打开面板/发消息之后基本不会再需要它。
 */

import { useEffect, useState } from "react";
import type { PanelApi } from "../shared/types";

/** 跟 manifest 里 `contributes.workbench.examples` 保持一致。 */
const EXAMPLES = [
  "按 category 给兴趣点分类着色",
  "找出 500 米内没有咖啡店的街区",
  "把选中的要素导出成 SHP",
];

const TOOLKIT = "gis";

export function mount(root: HTMLElement, api: PanelApi) {
  root.innerHTML = "";
  const host = document.createElement("div");
  host.className = "gis-launcher";
  root.appendChild(host);

  const render = () => {
    host.innerHTML = "";
    void paint(host, api);
  };
  void paint(host, api);

  /*
   * 会话切换或别处改了接入状态时跟着刷新。
   *
   * 不轮询 —— 挂一个自定义事件，谁改的谁发。面板上的开关会发这个。
   */
  const onChanged = () => render();
  window.addEventListener("workbench:agent-toolkits", onChanged);

  return () => {
    window.removeEventListener("workbench:agent-toolkits", onChanged);
    root.innerHTML = "";
  };
}

async function paint(host: HTMLElement, api: PanelApi) {
  /*
   * 先清空。
   *
   * `paint` 会被调用不止一次（初始 + 每次接入状态变化），而它是 append 的 ——
   * 不清就会叠出两张一模一样的卡片。这个 bug 只有两张卡并排时才看得出来，
   * 所以第一次实现时没发现。
   */
  host.innerHTML = "";
  let linked = false;
  try {
    const list = (await api.services.agent?.toolkits?.()) ?? [];
    linked = list.includes(TOOLKIT);
  } catch {
    // 宿主老版本没有这个能力 —— 那就当没接入，按钮仍可用（点了会失败并提示）。
  }

  const wrap = document.createElement("div");
  wrap.className = "gis-launch-card";

  const head = document.createElement("div");
  head.className = "gis-launch-head";

  const badge = document.createElement("span");
  badge.className = "gis-launch-badge";
  badge.textContent = "GIS";
  head.appendChild(badge);

  const title = document.createElement("span");
  title.className = "gis-launch-title";
  title.textContent = "地图 · 空间分析 · DuckDB";
  head.appendChild(title);

  const spacer = document.createElement("span");
  spacer.className = "gis-launch-gap";
  head.appendChild(spacer);

  if (linked) {
    const on = document.createElement("span");
    on.className = "gis-launch-on";
    on.textContent = "已接入";
    head.appendChild(on);
  } else {
    const link = document.createElement("button");
    link.type = "button";
    link.className = "gis-launch-link";
    link.textContent = "接入";
    link.addEventListener("click", async () => {
      link.disabled = true;
      try {
        const current = (await api.services.agent?.toolkits?.()) ?? [];
        await api.services.agent?.setToolkits?.([...new Set([...current, TOOLKIT])]);
        window.dispatchEvent(new CustomEvent("workbench:agent-toolkits"));
        api.ui.toast("Agent 现在可以操作地图了", "success");
        await paint(host, api);
      } catch (error) {
        api.ui.toast(`接入失败：${(error as Error).message}`, "error");
        link.disabled = false;
      }
    });
    head.appendChild(link);
  }

  wrap.appendChild(head);

  const list = document.createElement("div");
  list.className = "gis-launch-examples";
  for (const text of EXAMPLES) {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "gis-launch-example";
    chip.textContent = text;
    chip.title = "填进输入框（不会直接发送）";
    chip.addEventListener("click", () => {
      /*
       * 预填而不是直接发。
       *
       * 「给个起点」和「替你决定」是两件事 —— 用户点了之后还能改措辞，
       * 甚至改成完全不同的意图。直接发送等于把「策展」变成「代劳」。
       */
      window.dispatchEvent(new CustomEvent("workbench:composer-draft", { detail: { text } }));
    });
    list.appendChild(chip);
  }
  wrap.appendChild(list);

  host.appendChild(wrap);
}

/** 给 panel.tsx 用的 React 版（如果以后要换成组件）。 */
export function Launcher({ api }: { api: PanelApi }) {
  const [linked, setLinked] = useState(false);
  useEffect(() => {
    void api.services.agent?.toolkits?.().then((list) => setLinked(list.includes(TOOLKIT)));
  }, [api]);
  return <div className="gis-launcher" data-linked={linked} />;
}