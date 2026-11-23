import { describe, expect, it, vi } from "vitest";
import {
  DSH_SLOT_MAP,
  createDshRightTabsService,
  createDshSlotsService,
  summarizeDshSlots,
} from "./dsh-slots";

describe("dsh slots service", () => {
  it("accepts a register call shaped like the real ones", () => {
    // Verbatim shape from dsh-tiny-aquarium's sidebar entry.
    const slots = createDshSlotsService();
    const Component = () => null;
    slots.inject("sidebar.panellist", () => {
      slots.register({ name: "sidebar.panellist", id: "aquarium", order: 40, label: () => "水族箱" }, Component);
    });
    const [entry] = slots.list();
    expect(entry?.target).toBe("sidebar.primary");
    expect(entry?.id).toBe("aquarium");
    expect(entry?.label?.()).toBe("水族箱");
  });

  it("refuses a slot we cannot place and says which one", () => {
    // Mounting `main` in an unrelated panel would be reachable but wrong;
    // an honest refusal is better than a misleading success.
    const slots = createDshSlotsService();
    const callback = vi.fn();
    const dispose = slots.inject("main", callback);
    expect(callback).not.toHaveBeenCalled();
    expect(slots.unsupported()).toContain("main");
    expect(() => dispose()).not.toThrow();
  });

  it("runs the inject callback immediately for a supported slot", () => {
    const slots = createDshSlotsService();
    const callback = vi.fn();
    slots.inject("shell.overlay", callback);
    expect(callback).toHaveBeenCalledOnce();
  });

  it("orders entries the way dsh does (lower first)", () => {
    const slots = createDshSlotsService();
    const C = () => null;
    slots.register({ name: "shell.overlay", id: "late", order: 100 }, C);
    slots.register({ name: "shell.overlay", id: "early", order: -100 }, C);
    expect(slots.list().map((entry) => entry.id)).toEqual(["early", "late"]);
  });

  it("keeps entries without an order behind the ones that have one", () => {
    const slots = createDshSlotsService();
    const C = () => null;
    slots.register({ name: "shell.overlay", id: "plain" }, C);
    slots.register({ name: "shell.overlay", id: "ordered", order: 5 }, C);
    expect(slots.list().map((entry) => entry.id)).toEqual(["ordered", "plain"]);
  });

  it("undoes exactly what one inject registered", () => {
    // The disposer must not remove a neighbour's entry — plugins share slots.
    const slots = createDshSlotsService();
    const C = () => null;
    slots.register({ name: "shell.overlay", id: "keep" }, C);
    const dispose = slots.inject("shell.overlay", () => {
      slots.register({ name: "shell.overlay", id: "mine" }, C);
    });
    expect(slots.list()).toHaveLength(2);
    dispose();
    expect(slots.list().map((entry) => entry.id)).toEqual(["keep"]);
  });

  it("fires onChange so the host can repaint", () => {
    // Without this a plugin registering into an already-rendered slot stays
    // invisible until something unrelated triggers a render.
    const onChange = vi.fn();
    const slots = createDshSlotsService({ onChange });
    slots.register({ name: "shell.overlay", id: "x" }, () => null);
    expect(onChange).toHaveBeenCalled();
  });

  it("survives an inject callback that throws", () => {
    const slots = createDshSlotsService();
    expect(() => slots.inject("shell.overlay", () => { throw new Error("boom"); })).not.toThrow();
  });

  it("disposes everything on unmount", () => {
    const slots = createDshSlotsService();
    slots.register({ name: "shell.overlay", id: "a" }, () => null);
    slots.register({ name: "sidebar.panellist", id: "b" }, () => null);
    slots.disposeAll();
    expect(slots.list()).toHaveLength(0);
  });

  it("maps every common dsh slot to something real", () => {
    // The map is the contract with the market; an empty target would silently
    // drop registrations.
    for (const [from, to] of Object.entries(DSH_SLOT_MAP)) {
      // Identity mapping is fine when the workbench slot is literally named the
      // same (`composer.actions`); what must not happen is an empty target,
      // which would silently drop every registration for that slot.
      expect(to.length).toBeGreaterThan(0);
      expect(from.length).toBeGreaterThan(0);
    }
  });
});

describe("summarizeDshSlots", () => {
  it("names what could not be placed", () => {
    const slots = createDshSlotsService();
    slots.register({ name: "shell.overlay", id: "a" }, () => null);
    slots.inject("main", () => {});
    const text = summarizeDshSlots(slots);
    expect(text).toContain("1 处界面已挂载");
    expect(text).toContain("main");
  });

  it("says so when nothing was registered", () => {
    expect(summarizeDshSlots(createDshSlotsService())).toContain("没有注册界面");
  });
});

describe("dsh slots subscription", () => {
  it("tells the host when an entry lands", () => {
    // A registration can arrive after the slot already painted; the host needs
    // a signal or the component never appears.
    const slots = createDshSlotsService();
    const listener = vi.fn();
    slots.subscribe(listener);
    slots.register({ name: "shell.overlay", id: "x" }, () => null);
    expect(listener).toHaveBeenCalled();
  });

  it("stops telling a listener that unsubscribed", () => {
    const slots = createDshSlotsService();
    const listener = vi.fn();
    const off = slots.subscribe(listener);
    off();
    slots.register({ name: "shell.overlay", id: "x" }, () => null);
    expect(listener).not.toHaveBeenCalled();
  });
});

describe("right-hand pane tabs", () => {
  it("keeps tab types in their own ledger, apart from pane contents", () => {
    // Conflating the two is what broke dsh-plan-note: it declares a tab type and
    // then registers the pane body into the same keyed slot, and a shared ledger
    // reported the second one as a duplicate.
    const slots = createDshSlotsService();
    const tabs = createDshRightTabsService();

    tabs.register({ id: "plan-note", kind: "plan-note", title: "计划批注" });
    const dispose = slots.register(
      { name: "sidebar.right.pane.tab", key: "plan-note" },
      () => null,
    );

    expect(tabs.list()).toEqual([{ id: "plan-note", kind: "plan-note", title: "计划批注" }]);
    expect(slots.list().map((entry) => entry.id)).toEqual(["plan-note"]);
    expect(slots.unsupported()).toEqual([]);
    dispose();
  });

  it("accepts a locale map as the title", () => {
    const tabs = createDshRightTabsService();
    tabs.register({ id: "note", title: { "zh-CN": "批注", en: "Notes" } });
    expect(tabs.list()[0]?.title).toBe("批注");
  });

  it("drops the declaration when its disposer runs", () => {
    const tabs = createDshRightTabsService();
    const dispose = tabs.register({ id: "note" });
    dispose();
    expect(tabs.list()).toEqual([]);
  });
});
