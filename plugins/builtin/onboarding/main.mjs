/**
 * First-run guide: packaged builds ship without a model account, so a fresh
 * profile cannot chat until a provider exists. This plugin opens a short
 * connect-provider overlay once, and stays out of the way afterwards.
 */
// `workbench` is the bundled local gateway: it only resolves when the developer
// gateway is running, so it must not count as "the user configured a provider".
const USABLE = (provider) => provider.id !== "workbench" && provider.models > 0;

export async function activate(ctx) {
  ctx.commands.handle("onboarding.open", () => ({ overlay: "onboarding" }));

  // Only nag real installs. Developers and the focused test scripts launch from
  // source with their own gateway, so auto-opening here would block every run.
  const mode = process.env.PI_WORKBENCH_ONBOARDING;
  if (mode === "off" || (process.defaultApp === true && mode !== "force")) return;

  const state = (await ctx.store.get()) ?? {};
  if (state.dismissed) return;

  // Other plugins register their providers during activation; wait one beat so
  // an existing profile does not see the guide just because it loaded late.
  setTimeout(() => {
    void (async () => {
      try {
        const providers = await ctx.services.agent.providers();
        if (providers.some(USABLE)) {
          await ctx.store.set({ ...state, dismissed: true });
          return;
        }
        ctx.ui.showOverlay("onboarding", "auto");
      } catch (error) {
        ctx.log.debug("onboarding: provider probe failed", error);
      }
    })();
  }, 1500);
}
