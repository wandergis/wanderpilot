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
  const mode = process.env.WANDERPILOT_ONBOARDING;
  if (mode === "off" || (process.defaultApp === true && mode !== "force")) return;

  const state = (await ctx.store.get()) ?? {};
  // `dismissed` means "this person has a working setup, stop nagging" — it is not
  // "never speak to me again". Treating it as permanent meant that losing every
  // provider (a gateway removed from the store, a profile reset) left a chat box
  // that could not send and a guide that would never come back. Re-check below;
  // only the usable-provider branch keeps it dismissed.

  // Providers are registered by other plugins during activation, and the agent
  // engine that answers `providers()` is created after `host.initialize()`. A
  // single probe 1.5s later raced that boot: on a slow start the engine was
  // still undefined, `providers()` returned `[]`, and a profile that already had
  // a working provider was shown the setup guide again — every launch.
  //
  // Poll instead. An empty list only means "nothing configured" once the engine
  // has had a fair chance to come up; until then it means "not ready yet".
  void (async () => {
    const deadline = Date.now() + 20_000;
    let attempts = 0;
    while (Date.now() < deadline) {
      // 500ms, then back off to 1s — fast enough to catch a quick boot, quiet
      // enough not to hammer the bridge for twenty seconds.
      await new Promise((resolve) => setTimeout(resolve, attempts < 4 ? 500 : 1000));
      attempts += 1;
      let providers;
      try {
        providers = await ctx.services.agent.providers();
      } catch (error) {
        // The bridge rejects until the engine exists; that is "not ready", not
        // "no provider".
        ctx.log.debug("onboarding: provider probe not ready", error);
        continue;
      }
      if (!Array.isArray(providers)) continue;
      if (providers.some(USABLE)) {
        await ctx.store.set({ ...state, dismissed: true });
        return;
      }
      // Anything usable? no. But an empty list means "the engine has no
      // providers registered *yet*" — plugins register during their own
      // activation, so this probe can legitimately see [] several times before
      // the first real answer. Keep waiting in that case.
      //
      // Only a non-empty, entirely-unusable list is a settled answer: the engine
      // is up, providers exist, and none of them can serve a model.
      if (providers.length === 0) continue;
      // Settled: clear the flag so the next launch re-evaluates instead of
      // trusting a decision made back when a working provider existed. Written
      // once — this used to sit above the `continue` and re-wrote the store on
      // every poll for twenty seconds.
      if (state.dismissed) await ctx.store.set({ ...state, dismissed: false });
      break;
    }
    ctx.ui.showOverlay("onboarding", "auto");
  })();
}
