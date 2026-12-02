/**
 * 底图切换。
 *
 * 底图是「同一份数据好看难看」的最大变量：深色上橙色 POI 很跳，浅灰上就糊。
 * 原来只能去改配置，界面上没有任何入口。
 *
 * 四套风格都来自 OpenFreeMap（免 key）。预设清单在主进程，这里只负责显示 ——
 * URL 不该在界面里硬编码一份。
 */
import { useEffect, useRef, useState } from "react";
import type { PanelApi } from "../shared/types";
import { BasemapIcon } from ".//icons";

interface Preset {
  id: string;
  label: string;
  hint: string;
}

export function BasemapMenu({ api }: { api: PanelApi }) {
  const [open, setOpen] = useState(false);
  const [presets, setPresets] = useState<Preset[]>([]);
  const [current, setCurrent] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const holder = useRef<HTMLDivElement | null>(null);

  /*
   * 拉预设。
   *
   * 要重试 —— 面板在渲染进程先挂载，插件 main 在 worker 里异步激活，第一次
   * 必然 `No RPC handler`。跟 `panel.hello`、`demo.available` 是同一个时序问题。
   */
  useEffect(() => {
    let tries = 0;
    let timer = 0;
    let alive = true;
    const probe = () => {
      tries += 1;
      void api.rpc
        .invoke("basemap.presets")
        .then((result) => {
          if (!alive) return;
          const data = result as { presets?: Preset[]; current?: string | null };
          setPresets(data.presets ?? []);
          setCurrent(data.current ?? null);
        })
        .catch(() => {
          if (!alive || tries >= 16) return;
          timer = window.setTimeout(probe, 250);
        });
    };
    probe();
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [api]);

  /* 点外面收起来。用 mousedown 而不是 click —— click 要等 mouseup。 */
  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent) => {
      if (!holder.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  const pick = async (preset: Preset) => {
    if (busy || preset.id === current) {
      setOpen(false);
      return;
    }
    setBusy(true);
    try {
      await api.rpc.invoke("basemap.set", { id: preset.id });
      setCurrent(preset.id);
    } catch (error) {
      api.ui.toast(`换底图失败：${(error as Error).message}`, "error");
    } finally {
      setBusy(false);
      setOpen(false);
    }
  };

  return (
    <div className="gis-basemap" ref={holder}>
      <button
        type="button"
        className={`gis-icon-chip${open ? " is-on" : ""}`}
        onClick={() => setOpen((value) => !value)}
        title="底图"
        aria-label="底图"
      >
        <BasemapIcon />
      </button>

      {open ? (
        <div className="gis-basemap-menu">
          {presets.map((preset) => (
            <button
              key={preset.id}
              type="button"
              className={`gis-basemap-item${preset.id === current ? " is-on" : ""}`}
              onClick={() => void pick(preset)}
              disabled={busy}
            >
              <span className="gis-basemap-name">{preset.label}</span>
              <span className="gis-basemap-hint">{preset.hint}</span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}