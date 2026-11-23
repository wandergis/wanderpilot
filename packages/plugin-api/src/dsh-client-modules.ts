/**
 * A browser module system for dsh client bundles, following the semantics of
 * `@deepseek-ai/dsh-client-modules` (the package that owns this in dsh itself).
 *
 * Why this is a rewrite rather than a patch
 * -----------------------------------------
 * The first attempt inferred the contract from how plugins *used* it, and got
 * three things wrong in ways that only showed up at runtime:
 *
 *   1. It loaded bundles with `new Function(source)` / `import(url)`. dsh loads
 *      them as classic `<script>` tags. A dsh bundle is a compiled artifact that
 *      expects global scope, and chunks are requested as more scripts.
 *   2. It gave a chunk the same module id as its entry, so `require.async` had to
 *      guess which registration was new. dsh keys a chunk as `<owner>/<file>`,
 *      which makes the lookup exact.
 *   3. It ran the factory immediately. dsh separates *registration* (running the
 *      script only records the factory) from *materialization* (calling the
 *      factory for its exports). Without that split a bundle that registers more
 *      than one module — or registers a chunk ahead of another — breaks.
 *
 * The source of truth is `packages/client/modules/src/client/system.ts` in
 * deepseek-ai/deepseek-harness. This file follows it where it matters and says
 * so where it deliberately does not (see `ClientModuleSystemOptions`).
 */

/** dsh requires a chunk filename to look like `client.<name>.js`. */
const CLIENT_CHUNK = /^client\.[A-Za-z0-9][A-Za-z0-9._-]*\.js$/;

/** What a bundle hands to `window.__ModuleLoader__.load`. */
export interface ClientBundleRegistration {
  id: string;
  /** Set for a package-local chunk; absent for the entry bundle. */
  chunk?: string;
  factory: (require: ClientBundleRequire) => unknown;
}

/** The `require` a factory receives. */
export interface ClientBundleRequire {
  (specifier: string): unknown;
  /** Resolve a package-relative asset reference. */
  asset?: (reference: string) => string;
  /** Load a sibling chunk (`./client.scene.js`) or another module. */
  async: (specifier: string) => Promise<unknown>;
}

interface Record_ {
  id: string;
  ownerId: string;
  exports: unknown;
}

export interface ClientModuleSystemOptions {
  /**
   * Executes one bundle URL. Defaults to a `<script>` tag, which is what dsh
   * does; a host without a document can supply its own transport.
   */
  loadBundle?: (url: string) => Promise<void>;
  /** Resolves an asset reference to a URL. */
  resolveAsset?: (reference: string) => string;
  /** Modules that are already in the table (react, the primitives shim, …). */
  modules?: Record<string, unknown>;
  /** Base URL for chunk requests; the entry's directory. */
  chunkBase?: string;
  /**
   * Reports every bundle execution. A chunk that loads without registering is
   * otherwise invisible — the plugin just renders an empty scene.
   */
  onLoad?: (url: string, error?: string) => void;
}

/** Loads a script the way dsh does, and resolves once it has run. */
function loadWithScriptTag(url: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const element = document.createElement("script");
    element.async = true;
    element.src = url;
    element.addEventListener("load", () => {
      element.remove();
      resolve();
    });
    element.addEventListener("error", () => {
      element.remove();
      reject(new Error(`dsh-client: bundle script ${url} failed to load`));
    });
    document.head.append(element);
  });
}

/**
 * The module table plus the loader that fills it.
 *
 * One instance owns one plugin's bundles. Registration and materialization are
 * separate steps, exactly as upstream: running a script calls `load()`, which
 * stores the factory; nothing from the plugin executes until something asks for
 * its exports.
 */
export class ClientModuleSystem {
  private readonly factories = new Map<string, ClientBundleRegistration>();
  private readonly cache = new Map<string, Record_>();
  private readonly inflight = new Map<string, Promise<void>>();
  private readonly executed = new Set<string>();
  private readonly loadBundle: (url: string) => Promise<void>;
  private readonly materializing = new Set<string>();

  constructor(private readonly options: ClientModuleSystemOptions = {}) {
    this.loadBundle = options.loadBundle ?? loadWithScriptTag;
    for (const [id, exports] of Object.entries(options.modules ?? {})) {
      this.cache.set(id, { id, ownerId: id, exports });
    }
  }

  /** The object installed as `window.__ModuleLoader__`. */
  loader(): { load: (registration: unknown) => void } {
    return {
      load: (registration) => this.register(registration),
    };
  }

  /** Registers one bundle factory. A duplicate is a bug, not a no-op. */
  private register(input: unknown): void {
    const registration = input as ClientBundleRegistration;
    if (!registration || typeof registration.id !== "string" || !registration.id) return;
    if (typeof registration.factory !== "function") return;
    if (registration.chunk !== undefined && !CLIENT_CHUNK.test(registration.chunk)) {
      throw new Error(`dsh-client: invalid package-local chunk ${JSON.stringify(registration.chunk)}`);
    }
    const id = registration.chunk === undefined ? registration.id : `${registration.id}/${registration.chunk}`;
    if (this.cache.has(id) || this.factories.has(id)) {
      throw new Error(`dsh-client: duplicate factory registration for "${id}" (bundle ran twice?)`);
    }
    this.factories.set(id, registration);
  }

  /** Runs one bundle URL so its factory lands. Transport is shared per URL. */
  private loadShared(url: string): Promise<void> {
    const pending = this.inflight.get(url);
    if (pending) return pending;
    const task = this.loadBundle(url)
      .then(() => {
        this.executed.add(url);
        this.options.onLoad?.(url);
      })
      .catch((error: unknown) => {
        this.options.onLoad?.(url, error instanceof Error ? error.message : String(error));
        throw error;
      })
      .finally(() => {
        this.inflight.delete(url);
      });
    this.inflight.set(url, task);
    return task;
  }

  /**
   * Loads a bundle and waits for the registration it is expected to produce.
   *
   * A script that runs without registering means a parse error or a throw part
   * way through — replaying it would stop at the same place, so it is reported
   * rather than retried.
   */
  async loadEntry(id: string, url: string): Promise<void> {
    if (this.cache.has(id) || this.factories.has(id)) return;
    await this.loadShared(url);
    if (!this.factories.has(id)) {
      throw new Error(`dsh-client: ${url} loaded without registering "${id}" via __ModuleLoader__.load`);
    }
  }

  /** Calls one factory for its exports, memoized. */
  private materialize(id: string): Record_ {
    const cached = this.cache.get(id);
    if (cached) return cached;
    const registration = this.factories.get(id);
    if (!registration) throw new Error(`dsh-client: no registered factory for "${id}"`);
    if (this.materializing.has(id)) {
      throw new Error(`dsh-client: require cycle through "${id}" (factory-form CJS has no partial exports)`);
    }
    this.materializing.add(id);
    try {
      const exports = registration.factory(this.makeRequire(registration.id));
      const record = { id, ownerId: registration.id, exports };
      this.cache.set(id, record);
      return record;
    } finally {
      this.materializing.delete(id);
    }
  }

  /** Builds the `require` handed to one factory. */
  private makeRequire(ownerId: string): ClientBundleRequire {
    const require = ((specifier: string): unknown => {
      const record = this.cache.get(specifier);
      if (record) return record.exports;
      if (this.factories.has(specifier)) return this.materialize(specifier).exports;
      throw new Error(
        `dsh-client: require("${specifier}") missed the module table — `
        + "not materialized and no registered factory",
      );
    }) as ClientBundleRequire;

    require.asset = (reference: string) =>
      this.options.resolveAsset ? this.options.resolveAsset(reference) : reference;

    require.async = async (specifier: string): Promise<unknown> => {
      if (!specifier.startsWith("./")) {
        const record = this.cache.get(specifier);
        if (record) return record.exports;
        if (this.factories.has(specifier)) return this.materialize(specifier).exports;
        throw new Error(`dsh-client: require.async("${specifier}") is not a known module`);
      }
      const fileName = specifier.slice(2);
      if (!CLIENT_CHUNK.test(fileName)) {
        throw new Error(`dsh-client: invalid relative chunk request ${JSON.stringify(specifier)}`);
      }
      return this.importChunk(ownerId, fileName);
    };

    return require;
  }

  /** Loads, registers and materializes one sibling chunk. */
  private async importChunk(ownerId: string, fileName: string): Promise<unknown> {
    const id = `${ownerId}/${fileName}`;
    const cached = this.cache.get(id);
    if (cached) return cached.exports;
    if (!this.factories.has(id)) {
      const base = this.options.chunkBase;
      if (!base) throw new Error(`dsh-client: no chunk base for "${ownerId}"`);
      const url = `${base.replace(/\/?$/, "/")}${fileName}`;
      await this.loadShared(url);
      if (!this.factories.has(id)) {
        throw new Error(`dsh-client: ${url} loaded without registering "${id}" via __ModuleLoader__.load`);
      }
    }
    return this.materialize(id).exports;
  }

  /** Gets one module's exports, loading its entry first when needed. */
  get(id: string): unknown {
    return this.materialize(id).exports;
  }

  /** Ids currently registered or materialized, for diagnostics. */
  ids(): string[] {
    return [...new Set([...this.cache.keys(), ...this.factories.keys()])];
  }
}