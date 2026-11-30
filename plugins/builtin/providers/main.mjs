import {
  modelDrift,
  normalizeProvider,
  normalizeProviders,
  probeProvider,
  inferModelCapabilities,
  providerToContribution,
} from "./provider-spec.mjs";

/**
 * Owns user-defined model providers. Registrations live in the plugin store so
 * disabling this plugin removes every provider it contributed.
 */
export async function activate(ctx) {
  const registered = new Set();

  const readProviders = async () => normalizeProviders(await ctx.store.get());

  /**
   * Drops a capability that only restates the inference, before the write.
   *
   * The read path cannot tell "the endpoint said text-only" from "we guessed
   * text-only", and once a guess is on disk it shadows every later improvement —
   * five Alibaba models kept an empty capability long after the catalogue knew
   * better. Only the fields the endpoint (or the user) actually supplied are
   * worth persisting; everything else is re-derived on the next load.
   */
  const withoutDerived = (providers) =>
    providers.map((provider) => ({
      ...provider,
      models: (provider.models ?? []).map((model) => {
        const inferred = inferModelCapabilities(model.id);
        const sameInput =
          JSON.stringify([...(model.input ?? [])].sort()) === JSON.stringify([...inferred.input].sort());
        const sameReasoning = model.reasoning === inferred.reasoning;
        const { input, reasoning, ...rest } = model;
        return {
          ...rest,
          // Kept only when it disagrees with the inference, which is the only
          // signal that something more authoritative than the catalogue said so.
          ...(sameInput ? {} : { input }),
          ...(sameReasoning ? {} : { reasoning }),
        };
      }),
    }));

  const persistProviders = async (providers) => {
    await ctx.store.set({ version: 1, providers: withoutDerived(providers) });
    await sync();

    ctx.agent.refreshProviders();
  };

  const sync = async () => {
    const providers = (await readProviders()).filter((provider) => provider.enabled);
    const desired = new Set(providers.map((provider) => provider.id));
    for (const provider of providers) {
      ctx.agent.registerProvider(providerToContribution(provider));
      registered.add(provider.id);
    }
    for (const id of [...registered]) {
      if (desired.has(id)) continue;
      ctx.agent.unregisterProvider(id);
      registered.delete(id);
    }
    return providers.length;
  };

  await sync();

  // Settings is the single management surface: there is no second provider page.
  ctx.commands.handle("providers.open", async () => ({
    overlay: "settings",
    section: "models",
  }));
  ctx.commands.handle("providers.add", async () => ({
    overlay: "settings",
    section: "models:new",
  }));

  // The settings page manages providers inline; these commands keep validation,
  // persistence and live registration inside the plugin that owns the store.
  ctx.commands.handle("providers.list", async () => ({ data: await readProviders() }));

  // Re-read the store and re-register. The main process writes imported providers
  // after this plugin has already activated, so without this the new entries sit in
  // the store unused until the next launch.
  ctx.commands.handle("providers.reload", async () => ({ data: { count: await sync() } }));

  ctx.commands.handle("providers.save", async ({ args }) => {
    let payload;
    try {
      payload = JSON.parse(args || "{}");
    } catch {
      return { data: { ok: false, errors: ["Invalid provider payload."] } };
    }
    // A provider with no models is a valid state, not a mistake.
    //
    // Its list may come from the endpoint (the gateway preset ships none on
    // purpose), and a gateway that is down when you add it has nothing to report
    // yet. Refusing the save left the user with a form they could fill in and not
    // submit — the only way forward was to invent a model id and then delete it.
    // The editor already probes on open, so the list is filled whenever the
    // endpoint answers.
    const result = normalizeProvider(payload, { requireModels: false });
    if (!result.provider) return { data: { ok: false, errors: result.errors } };
    const current = await readProviders();
    const existing = current.find((provider) => provider.id === result.provider.id);
    const provider = {
      ...result.provider,
      // An edit that leaves the key blank keeps the stored secret.
      apiKey: result.provider.apiKey || existing?.apiKey || "",
      // Provenance survives edits; old stores without it stay local.
      origin: result.provider.origin ?? existing?.origin,
      // A save that did not touch the model list keeps the preset marker. Without
      // this the marker never reaches the store and a preset provider is
      // indistinguishable from a hand-written one on the next launch.
      ...(result.provider.modelsFromPreset === true || existing?.modelsFromPreset === true
        ? { modelsFromPreset: true }
        : {}),
    };
    await persistProviders([
      ...current.filter((entry) => entry.id !== provider.id),
      provider,
    ]);
    return { data: { ok: true, id: provider.id } };
  });

  /**
   * Compares each provider's saved model list against what its endpoint serves.
   *
   * **Reports by default; writes only when asked.** The previous version wrote
   * the probed list straight into the store, and the settings page called it once
   * per five minutes whenever it was open. So a hand-picked list — a gateway
   * narrowed to two models, or one whose endpoint was momentarily answering with
   * a different catalogue — silently became whatever the endpoint returned next.
   * Configuration a person typed should never be rewritten by a timer.
   *
   * `{ apply: true }` performs the write, and only the settings page's explicit
   * "use the list from the endpoint" action sends it.
   */
  ctx.commands.handle("providers.refresh-models", async ({ args }) => {
    let apply = false;
    try {
      apply = JSON.parse(args || "{}").apply === true;
    } catch {
      // No payload means the reporting form, which is the safe default.
    }
    const current = await readProviders();
    const probed = await Promise.all(
      current.map(async (provider) => {
        try {
          const result = await probeProvider(provider);
          if (!result.ok || result.models.length === 0) {
            return { id: provider.id, ok: false, message: result.message ?? "No models returned." };
          }
          return { id: provider.id, ok: true, models: result.models };
        } catch (error) {
          return {
            id: provider.id,
            ok: false,
            message: error instanceof Error ? error.message : String(error),
          };
        }
      }),
    );

    const byId = new Map(probed.filter((entry) => entry.ok).map((entry) => [entry.id, entry.models]));

    // What differs, per provider. `added` is the model ids the endpoint serves
    // that the saved record does not have; `removed` is the reverse — a saved
    // model that the endpoint no longer lists, which is the interesting one
    // because it is usually why a model "suddenly stopped working".
    const diff = modelDrift(current, byId);

    if (apply && byId.size > 0) {
      const next = current.map((provider) => {
        if (!byId.has(provider.id)) return provider;
        // `probeProvider` reports bare ids. Writing those straight into the record
        // replaced every model object with a string, so the capability fields
        // (`input`, `reasoning`, window) vanished — the model picker then drew no
        // capability icons, because a string has no `.input`.
        //
        // Rebuild through the normalizer, and hand it what we already know about
        // each id: a model the endpoint still lists keeps its saved metadata, and
        // only genuinely new ids get inferred.
        const known = new Map((provider.models ?? []).map((model) => [model.id, model]));
        const merged = byId.get(provider.id).map((id) => known.get(id) ?? id);
        const rebuilt = normalizeProvider({ ...provider, models: merged }).provider;
        if (!rebuilt) return provider;
        // A live list replaces the fallback: the preset marker has done its job
        // and must go.
        const { modelsFromPreset: _drop, ...rest } = rebuilt;
        return rest;
      });
      await persistProviders(next);
    }
    return {
      data: {
        ok: true,
        applied: apply,
        updated: apply ? byId.size : 0,
        diff,
        failed: probed.filter((entry) => !entry.ok).map(({ id, message }) => ({ id, message })),
      },
    };
  });

  ctx.commands.handle("providers.remove", async ({ args }) => {
    let id;
    try {
      id = JSON.parse(args || "{}").id;
    } catch {
      return { data: { ok: false, errors: ["Invalid provider payload."] } };
    }
    const current = await readProviders();
    const next = current.filter((provider) => provider.id !== id);
    if (next.length === current.length) {
      return { data: { ok: false, errors: ["Provider not found."] } };
    }
    await persistProviders(next);
    return { data: { ok: true } };
  });

  /**
   * Bulk import keeps the "copy, then register once" contract: duplicates are
   * skipped by id, and the caller gets enough data to pick the first model of
   * the first imported provider.
   */
  ctx.commands.handle("providers.import", async ({ args }) => {
    let payload;
    try {
      payload = JSON.parse(args || "{}");
    } catch {
      return { data: { ok: false, errors: ["Invalid provider payload."] } };
    }
    const incoming = Array.isArray(payload.providers) ? payload.providers : [];
    const replace = payload.replace === true;
    const current = await readProviders();
    const next = [...current];
    const imported = [];
    let skipped = 0;
    for (const raw of incoming) {
      const result = normalizeProvider({
        ...raw,
        origin: raw.origin ?? raw.source,
      });
      if (!result.provider) {
        skipped += 1;
        continue;
      }
      const index = next.findIndex((provider) => provider.id === result.provider.id);
      if (index >= 0) {
        if (!replace) {
          skipped += 1;
          continue;
        }
        // Re-sync refreshes the source fields but keeps local-only choices.
        next[index] = {
          ...result.provider,
          enabled: next[index].enabled !== false,
          icon: next[index].icon ?? result.provider.icon,
          origin: next[index].origin ?? result.provider.origin,
        };
        imported.push(next[index]);
        continue;
      }
      next.push(result.provider);
      imported.push(result.provider);
    }
    if (imported.length === 0) {
      return { data: { ok: false, imported: 0, skipped, errors: ["Nothing new to import."] } };
    }
    await persistProviders(next);
    const first = imported[0];
    return {
      data: {
        ok: true,
        imported: imported.length,
        skipped,
        ids: imported.map((provider) => provider.id),
        first: first?.models?.[0]?.id
          ? { provider: first.id, model: first.models[0].id }
          : undefined,
      },
    };
  });

  ctx.commands.handle("providers.apply", async () => {
    const count = await sync();
    ctx.agent.refreshProviders();
    return { data: { count } };
  });

  ctx.commands.handle("providers.probe", async ({ args }) => {
    let input;
    try {
      input = JSON.parse(args || "{}");
    } catch {
      return { data: { ok: false, message: "Invalid probe payload.", models: [] } };
    }
    const result = normalizeProvider(input.provider ?? input, { requireModels: false });
    if (!result.provider) {
      return { data: { ok: false, message: result.errors[0], models: [] } };
    }
    return { data: await probeProvider(result.provider) };
  });
}
