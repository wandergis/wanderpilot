# 示例：手写 DOM，零构建

同一个面板的第三种写法。**没有构建步骤** —— `entry` 直接指向源文件，宿主加载的就是它。

**它不是默认选项。** 便宜的是构建，贵的是后面每加一个状态都要手工同步 DOM。
超过两三种互相影响的状态之后，React / Vue 那两份示例会明显更省事——而"省事"
在插件这种东西上，指的是你以后还敢改它。


> **这里的所有样式、字号、间距都只是这一份的样子，不是规范。**
> 照抄结构就行 —— 视觉是你的活，见 `visual.md`。

## 目录

```text
demo.focus-plain/
  plugin.json
  main.mjs
  ui/
    panel.mjs      ← entry 直接指这里，没有 build/
```

## plugin.json

```json
{
  "id": "demo.focus-plain",
  "name": "Focus (plain)",
  "version": "1.0.0",
  "apiVersion": "1.0",
  "description": "A focus timer with no build step.",
  "main": "main.mjs",
  "contributes": {
    "commands": [{ "id": "focus-plain.start", "title": "Start focus block" }],
    "ui": [
      {
        "id": "focus-plain.hud",
        "slot": "chat.aside",
        "title": "Focus",
        "entry": "ui/panel.mjs"
      }
    ]
  }
}
```

注意 `entry` 是 `ui/panel.mjs` —— 一个源文件。没有 `build/` 目录。

## main.mjs

```js
export function activate(ctx) {
  ctx.commands.handle("focus-plain.start", async () => {
    const minutes = (await ctx.settings.get()).duration ?? 25;
    await ctx.store.set({ startedAt: Date.now(), minutes });
    return { refresh: true };
  });
  return () => {};
}
```

## ui/panel.mjs

```js
const STYLE = `
  .focus { padding: 12px 14px; font-family: var(--font-ui); }
  .focus-time {
    font: 600 26px/1.1 var(--font-mono);
    /* 每秒变一次的数字，不用等宽字体会左右抖 */
    font-variant-numeric: tabular-nums;
    color: var(--color-text);
  }
  .focus-time.live { color: var(--color-accent); }
  .focus-sub { margin-top: 4px; font-size: 11.5px; color: var(--color-text-dim); }
  .focus-btn {
    margin-top: 10px; padding: 5px 12px;
    border: 1px solid var(--color-border-strong); border-radius: 6px;
    background: transparent; color: var(--color-text);
    font: 500 12px var(--font-ui); cursor: pointer;
  }
  .focus-btn:disabled { cursor: default; opacity: .45; }
`;

const formatLeft = (ms) => {
  const total = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
};

export function mount(root, api) {
  // 加一个作用域属性，样式才有地方挂，也不会漏到宿主别的面板上。
  root.dataset.pwUi = "focus-plain";
  root.innerHTML = `
    <style>${STYLE}</style>
    <div class="focus">
      <div class="focus-time" data-time>—</div>
      <div class="focus-sub" data-sub></div>
      <button type="button" class="focus-btn" data-btn>开始</button>
    </div>
  `;

  const time = root.querySelector("[data-time]");
  const sub = root.querySelector("[data-sub]");
  const button = root.querySelector("[data-btn]");

  let state = {};
  let clock;

  const paint = () => {
    const running = Boolean(state.startedAt);
    const left = running ? state.minutes * 60_000 - (Date.now() - state.startedAt) : 0;
    const done = running && left <= 0;

    time.textContent = running ? formatLeft(left) : "—";
    time.classList.toggle("live", running && !done);
    sub.textContent = done
      ? "区块已结束"
      : running
        ? `${state.minutes} 分钟区块进行中`
        : "今天还没开始";
    button.textContent = running && !done ? "进行中" : "开始";
    button.disabled = running && !done;
  };

  const load = async () => {
    state = (await api.store.get()) ?? {};
    paint();
    // 只有计时进行中才需要每秒重绘。
    clearInterval(clock);
    if (state.startedAt && state.minutes * 60_000 - (Date.now() - state.startedAt) > 0) {
      clock = setInterval(paint, 1000);
    } else {
      clock = undefined;
    }
  };

  button.addEventListener("click", () => {
    void api.services.commands.invoke("focus-plain.start");
  });

  const off = api.events.on("plugin:data", () => void load());
  void load();

  // 清理函数不能省：不解绑的话，reload 之后旧的定时器和监听器还在跑。
  return () => {
    clearInterval(clock);
    off();
    root.innerHTML = "";
  };
}
```

## 实测大小

```text
ui/panel.mjs   2.7 KB   （源文件就是产物，没压缩）
```

比 React 版（3 KB）还小一点，因为它没有框架的运行时开销。压缩一下会更小，但没必要 ——
2.7 KB 的源文件宿主直接加载，改完存盘就能 reload。

## 什么时候不用这个写法

- **状态超过两三种**。手写 DOM 的更新时间就会散落在各个地方，容易漏。
- **有列表**。每次重绘要 diff 或者整个重建，重建会丢输入焦点。
- **需要复用**。没有组件机制，同样的按钮要写两遍。

到了这些情况，看 `example-react.md` —— 3 KB 换回状态管理，很值。

## 一个值得学的细节

`paint()` 是一个**纯函数**：读 `state`，写 DOM，不处理事件。所有状态变化都走它。
这样即使换成 React，逻辑也是一样的，只是把 `time.textContent = …` 换成 `jsx(...)`。

先想清楚"什么变了要重绘什么"，比先选框架重要。

---

## 别在 test.html 里调这个面板

写完 `mount` 之后，**直接 `plugin_reload` 看那个面板**。不要另外建一个 HTML 页面把
同样的 DOM 搭一遍 —— 那等于写两遍，而且搬回来之后容器宽度、主题变量、宿主的 CSS
全都会变，你还是得再调一轮。

真面板里有你要的一切：真实宽度、真实主题、真实相邻面板。**看到的就是最终效果。**
