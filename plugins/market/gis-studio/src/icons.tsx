/**
 * HUD 用的小图标。
 *
 * 为什么按钮改成图标：面板只有 317px 宽，而顶栏要放 4 个面板开关 + 2 个工具 +
 * 导入 + 坐标 + 缩放。全用文字实测溢出 12px —— flex 把每个按钮压到最小内容
 * 宽度再换行，「图层」竖成两行、「+ 导入」竖成三行，一眼就看出坏了。
 *
 * 图标只有 13px，文字按钮要 31-47px。四个面板开关换掉就省出 100px 左右，
 * 这才是根因上解决，而不是把字号再调小。
 *
 * 用内联 SVG 而不是图标库：这几个形状简单，为它们引一个几百 KB 的依赖不值得。
 */

const base = {
  width: 13,
  height: 13,
  viewBox: "0 0 16 16",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.5,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  "aria-hidden": true,
};

/** 图层：三张叠起来的纸 */
export function LayersIcon() {
  return (
    <svg {...base}>
      <path d="M8 2.2 14 5.4 8 8.6 2 5.4z" />
      <path d="M2 8.4 8 11.6l6-3.2" />
      <path d="M2 11.2 8 14.4l6-3.2" opacity=".55" />
    </svg>
  );
}

/** 数据：表格 */
export function TableIcon() {
  return (
    <svg {...base}>
      <rect x="2.2" y="3" width="11.6" height="10" rx="1.4" />
      <path d="M2.2 6.3h11.6M6.2 6.3V13" />
    </svg>
  );
}

/** 分析：三个点连线，像一次空间关系 */
export function AnalysisIcon() {
  return (
    <svg {...base}>
      <circle cx="4" cy="11.4" r="1.6" />
      <circle cx="11.6" cy="11.4" r="1.6" />
      <circle cx="8" cy="4.2" r="1.6" />
      <path d="M5.3 10.3 7.4 5.4M10.3 10.3 8.6 5.4M5.6 11.4h4.8" opacity=".6" />
    </svg>
  );
}

/** SQL：终端提示符 */
export function SqlIcon() {
  return (
    <svg {...base}>
      <rect x="2.2" y="2.8" width="11.6" height="10.4" rx="1.4" />
      <path d="M5 6.2 7 8l-2 1.8M8.6 10.2h2.6" />
    </svg>
  );
}

/** 导入：一个向上的箭头进托盘 */
export function ImportIcon() {
  return (
    <svg {...base}>
      <path d="M8 10.5V2.6M8 2.6 5.2 5.5M8 2.6l2.8 2.9" />
      <path d="M2.6 10.2v2.2a1 1 0 0 0 1 1h8.8a1 1 0 0 0 1-1v-2.2" />
    </svg>
  );
}

/** 框选：虚线方框 */
export function BoxSelectIcon() {
  return (
    <svg {...base} strokeDasharray="2.4 1.8">
      <rect x="2.6" y="2.6" width="10.8" height="10.8" rx="1.2" />
    </svg>
  );
}

/** 检查：测量时的勾 */
export function MeasureIcon() {
  return (
    <svg {...base}>
      <path d="M3 12.6 13 3.4" />
      <path d="M6.2 3.4h6.4v6.4" opacity=".55" />
    </svg>
  );
}
/** 底图：一张叠起来的地图纸 */
export function BasemapIcon() {
  return (
    <svg {...base}>
      <path d="M2.4 4.2 5.8 2.6l4.4 1.6 3.4-1.6v9.2l-3.4 1.6-4.4-1.6-3.4 1.6z" />
      <path d="M5.8 2.6v9.2M10.2 4.2v9.2" opacity=".5" />
    </svg>
  );
}
