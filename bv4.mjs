import { chromium } from "playwright";
const b = await chromium.connectOverCDP("http://127.0.0.1:9500");
const page = b.contexts()[0].pages()[0];
await page.waitForTimeout(800);
const r = await page.evaluate(async () => {
  const res = await window.workbenchBridge.invoke("dsh-import:market-fetch", ["dsh-theme-holo"]);
  const item = (res?.items ?? [])[0];
  return {
    warnings: res?.warnings ?? [],
    count: (res?.items ?? []).length,
    item: item ? { cls: item.classification, themes: (item.themes ?? []).length, kind: item.kind } : null,
  };
});
console.log(JSON.stringify(r, null, 1).slice(0, 600));
await b.close();
