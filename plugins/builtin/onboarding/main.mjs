/**
 * First-run guide: packaged builds ship without a model account, so a fresh
 * profile cannot chat until a provider exists. This plugin opens a short
 * connect-provider overlay on the first launch of an install, and never again.
 *
 * ## "Once" means once per install, not once per working setup
 *
 * The flag used to mean "this person has a usable provider", so losing them — a
 * gateway removed from the store, a profile reset, a provider disabled — brought
 * the guide back on the next launch. That is wrong twice over: someone who has
 * already read the guide is not a new user, and a first-run wizard appearing
 * months later reads as a bug.
 *
 * So the flag is written the first time the guide is shown, and nothing clears
 * it. A profile with no providers after that is a normal state — the empty model
 * picker already explains what to do, and there is a manual entry point
 * (`onboarding.open`) for anyone who wants the guide back.
 */

const FIRST_LAUNCH = "guideShown";

export async function activate(ctx) {
  ctx.commands.handle("onboarding.open", () => ({ overlay: "onboarding" }));

  // Only nag real installs. Developers and the focused test scripts launch from
  // source with their own gateway, so auto-opening here would block every run.
  const mode = process.env.WANDERPILOT_ONBOARDING;
  if (mode === "off" || (process.defaultApp === true && mode !== "force")) return;

  const store = (await ctx.store.get()) ?? {};
  if (store[FIRST_LAUNCH] === true) return;

  // Wait for the engine, then decide once.
  //
  // Providers are registered by other plugins during activation, and the engine
  // that answers `providers()` is created after `host.initialize()`. Polling for a
  // *usable provider* is what made the old version wait up to twenty seconds and
  // then fire late — and it could not tell "no engine yet" from "no providers",
  // because `providers()` answers `[]` for both.
  //
  // `ready()` answers that directly: while it is false the probe has no opinion.
  // Once it turns true the list is final, and one look settles it.
  void (async () => {
    const deadline = Date.now() + 20_000;
    while (Date.now() < deadline) {
      let ready = false;
      try {
        ready = ctx.services.agent.ready() === true;
      } catch (error) {
        // An older host without `ready()` — treat as not ready and keep waiting,
        // which is the same behaviour the old polling loop had.
        ctx.log.debug("onboarding: readiness probe unavailable", error);
      }
      if (ready) break;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }

    // Look twice, with a pause between.
    //
    // `ready()` answers "does an engine exist", not "have the plugins finished
    // registering their providers". Those are separate steps — a provider plugin
    // activates during `host.initialize()`, and the engine is built after it — so
    // on a slow launch the first look can legitimately see zero. One look then
    // meant a person with two configured providers got the setup guide anyway,
    // once, and there was no way to reproduce it afterwards.
    //
    // A second look costs 600ms on a first launch only, and it is the difference
    // between "this may be an empty list" and "this is an empty list".
    const readProviders = async () => {
      const providers = await ctx.services.agent.providers();
      return Array.isArray(providers)
        ? providers.filter((p) => p.id !== "workbench" && Number(p.models) > 0).length
        : 0;
    };
    let usable = false;
    try {
      // The bundled gateway id is excluded: it only resolves when a developer
      // gateway happens to be running, so counting it would hide a real first run.
      usable = (await readProviders()) > 0;
      if (!usable) {
        await new Promise((resolve) => setTimeout(resolve, 600));
        usable = (await readProviders()) > 0;
      }
    } catch (error) {
      // Could not read the list at all. Showing setup to someone who may already
      // be configured is worse than staying quiet, and they can open the guide
      // from the model picker.
      ctx.log.debug("onboarding: provider probe failed", error);
      return;
    }

    // Marked either way: whoever this is, the first launch is over. Marking before
    // showing means a crash during the overlay cannot re-trigger it later.
    await ctx.store.set({ ...store, [FIRST_LAUNCH]: true });
    if (usable) return;
    ctx.ui.showOverlay("onboarding", "auto");
  })();
}