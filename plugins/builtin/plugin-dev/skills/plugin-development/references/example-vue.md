# 示例：Vue + Vite

和 `example-react.md` **同一个面板**，换成 Vue。对照着看两种写法差在哪。

Vue 不在宿主里，所以要**自己打包进产物** —— 约 97 KB。这是真实的代价，换来的是
你熟悉的开发方式。


> **这里的所有样式、字号、间距都只是这一份的样子，不是规范。**
> 照抄结构就行 —— 视觉是你的活，见 `visual.md`。

## 目录

```text
demo.focus-vue/
  plugin.json
  main.mjs
  ui/
    Panel.vue
    panel.js
  build/
    panel.mjs          ← 由 vite 生成
  vite.config.mjs
  package.json
```

## plugin.json

```json
{
  "id": "demo.focus-vue",
  "name": "Focus (Vue)",
  "version": "1.0.0",
  "apiVersion": "1.0",
  "description": "A focus timer, written in Vue.",
  "main": "main.mjs",
  "contributes": {
    "commands": [{ "id": "focus-vue.start", "title": "Start focus block" }],
    "ui": [
      {
        "id": "focus-vue.hud",
        "slot": "chat.aside",
        "title": "Focus",
        "entry": "build/panel.mjs"
      }
    ]
  }
}
```

## main.mjs

```js
export function activate(ctx) {
  ctx.commands.handle("focus-vue.start", async () => {
    const minutes = (await ctx.settings.get()).duration ?? 25;
    await ctx.store.set({ startedAt: Date.now(), minutes });
    return { refresh: true };
  });
  return () => {};
}
```

## ui/Panel.vue

```vue
<script setup>
import { computed, onMounted, onUnmounted, ref } from "vue";

const props = defineProps({ api: { type: Object, required: true } });

const state = ref(undefined);   // undefined = 还没读到
const now = ref(Date.now());
let clock;
let off;

const formatLeft = (ms) => {
  const total = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
};

const running = computed(() => Boolean(state.value?.startedAt));
const left = computed(() =>
  running.value ? state.value.minutes * 60_000 - (now.value - state.value.startedAt) : 0,
);
const done = computed(() => running.value && left.value <= 0);

const load = async () => {
  state.value = (await props.api.store.get()) ?? {};
};

onMounted(() => {
  void load();
  off = props.api.events.on("plugin:data", load);
  // 只在计时进行中每秒重绘。
  clock = setInterval(() => {
    if (running.value) now.value = Date.now();
  }, 1000);
});

onUnmounted(() => {
  clearInterval(clock);
  off?.();
});
</script>

<template>
  <div class="focus">
    <!-- 加载中：骨架，不是转圈 -->
    <div v-if="state === undefined" class="focus-skeleton">…</div>

    <template v-else>
      <!-- 第一眼看到的东西：还剩多久。等宽字体让数字不左右抖。 -->
      <div class="focus-time" :class="{ live: running && !done }">
        {{ running ? formatLeft(left) : "—" }}
      </div>
      <div class="focus-sub">
        {{ done ? "区块已结束" : running ? `${state.minutes} 分钟区块进行中` : "今天还没开始" }}
      </div>
      <button
        type="button"
        class="focus-btn"
        :disabled="running && !done"
        @click="api.services.commands.invoke('focus-vue.start')"
      >
        {{ running && !done ? "进行中" : "开始" }}
      </button>
    </template>
  </div>
</template>

<style scoped>
.focus {
  padding: 12px 14px;
  font-family: var(--font-ui);
}
.focus-skeleton {
  font-size: 12px;
  opacity: 0.5;
}
.focus-time {
  font: 600 26px/1.1 var(--font-mono);
  font-variant-numeric: tabular-nums;
  color: var(--color-text);
}
.focus-time.live {
  color: var(--color-accent);
}
.focus-sub {
  margin-top: 4px;
  font-size: 11.5px;
  color: var(--color-text-dim);
}
.focus-btn {
  margin-top: 10px;
  padding: 5px 12px;
  border: 1px solid var(--color-border-strong);
  border-radius: 6px;
  background: transparent;
  color: var(--color-text);
  font: 500 12px var(--font-ui);
  cursor: pointer;
}
.focus-btn:disabled {
  cursor: default;
  opacity: 0.45;
}
</style>
```

## ui/panel.js

`entry` 指向的是这个文件 —— 它是一个普通 ES 模块，导出 `mount`：

```js
import { createApp, h } from "vue";
import Panel from "./Panel.vue";

export function mount(root, api) {
  const app = createApp({ render: () => h(Panel, { api }) });
  app.mount(root);
  return () => app.unmount();
}
```

## vite.config.mjs

```js
import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";

/**
 * 把最终 CSS 内联进 JS。
 *
 * 插件只有一个 entry，宿主加载时只 import 那一个模块 —— Vite 库模式默认把样式
 * 抽成旁边的 .css 文件，那个文件永远不会被加载。结果是面板能显示，但没有样式：
 * 看起来像 UA 默认渲染的裸元素。
 */
function inlineCssInJs() {
  return {
    name: "inline-css-in-js",
    apply: "build",
    enforce: "post",
    generateBundle(_options, bundle) {
      const css = Object.entries(bundle).filter(([name]) => name.endsWith(".css"));
      if (css.length === 0) return;
      const text = css.map(([, chunk]) => String(chunk.source)).join("\n");
      const entry = Object.values(bundle).find(
        (chunk) => chunk.type === "chunk" && chunk.isEntry,
      );
      if (!entry) return;
      entry.code +=
        `\nconst s = document.createElement("style");` +
        `s.textContent = ${JSON.stringify(text)};` +
        `document.head.appendChild(s);\n`;
      for (const [name] of css) delete bundle[name];
    },
  };
}

export default defineConfig({
  plugins: [vue(), inlineCssInJs()],
  build: {
    lib: { entry: "ui/panel.js", formats: ["es"], fileName: () => "panel.mjs" },
    outDir: "build",
    emptyOutDir: false,
    minify: "esbuild",
    target: "chrome126",
    cssCodeSplit: false,
  },
  // Vue 的运行时读 process.env.NODE_ENV。浏览器里没有 process，不替换就会在面板
  // 加载时报 "process is not defined"。
  define: { "process.env.NODE_ENV": '"production"' },
});
```

**`cssCodeSplit: false` 单独不够。** 它只是不拆成多个文件，库模式下 CSS 仍然不注入。
必须再加那个 `inlineCssInJs` 插件 —— 少了它，面板能显示但完全没有样式。

React（`example-react.md`）也是同一个坑，只是那个示例里插件叫 `inlineCss`。

另一个副作用：`emptyOutDir: false` 意味着上次残留的 `.css` 文件不会自动删掉。第一次
构建完检查一下 `build/` 里有没有多余的 `.css`，有就手动删掉，别让它跟着发布。

## package.json

```json
{
  "private": true,
  "type": "module",
  "scripts": { "build": "vite build" },
  "devDependencies": {
    "vite": "^8.0.0",
    "esbuild": "^0.28.0",
    "@vitejs/plugin-vue": "^5.0.0",
    "vue": "^3.5.0"
  }
}
```

**Vite 8 把 esbuild 拆成了独立依赖。** `minify: "esbuild"` 需要它，否则构建时
报 `transformWithEsbuild is deprecated and it now requires esbuild to be installed
separately`。上面已经列进去了。

## 实测大小

```text
build/panel.mjs   97.5 KB   （Vue 运行时 + 内联的样式）
```

对比 React 版的 3 KB。差的 94 KB 就是 Vue 运行时 —— 这是自己带框架的真实代价。

值不值：如果一个面板有复杂的响应式状态，Vue 的写法能省下的时间通常超过这 94 KB。
如果只是一个数字加一个按钮，手写 DOM（`example-plain.md`）是几百字节。

## 注意

- `onUnmounted` 里一定要 `clearInterval` 和退订 —— 宿主调 `mount` 返回的清理函数，
  那个函数里 `app.unmount()` 会触发 Vue 的卸载钩子，两者是接上的
- `defineProps` 里的 `api` 不能从全局拿 —— 它是每个插件实例独立的
- `<style scoped>` 可以用。Vue 会给选择器加 data 属性，和宿主的 CSS 不冲突
- 主题 token（`--color-text` 这类）在 scoped 样式里照常可用，它们定义在 `:root`

---

## 别在 test.html 里调这个面板

写完 `mount` 之后，**直接 `plugin_reload` 看那个面板**。不要另外建一个 HTML 页面把
同样的 DOM 搭一遍 —— 那等于写两遍，而且搬回来之后容器宽度、主题变量、宿主的 CSS
全都会变，你还是得再调一轮。

真面板里有你要的一切：真实宽度、真实主题、真实相邻面板。**看到的就是最终效果。**
