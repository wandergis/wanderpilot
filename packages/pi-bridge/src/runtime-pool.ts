import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { ModelRuntime } from "@earendil-works/pi-coding-agent";

/**
 * A profile keeps one model catalog, credential store and provider registry in
 * memory for as long as at least one engine is alive. Engines share the lease
 * and release it on disposal, so opening a second session does not re-read
 * `models.json` or rebuild the built-in model table.
 */
export interface ModelRuntimeLease {
  runtime: ModelRuntime;
  key: string;
  users: number;
  /** Provider ids registered on this runtime by any engine. */
  providers: Set<string>;
}

const pool = new Map<string, ModelRuntimeLease>();

function runtimeKey(profileDir: string): string {
  const modelsPath = join(resolve(profileDir), "models.json");
  return existsSync(modelsPath) ? modelsPath : `${resolve(profileDir)}::builtin`;
}

export async function acquireModelRuntime(profileDir: string): Promise<ModelRuntimeLease> {
  const key = runtimeKey(profileDir);
  let lease = pool.get(key);
  if (!lease) {
    lease = {
      runtime: await ModelRuntime.create({
        modelsPath: key.endsWith("::builtin") ? null : key,
        refreshOnCreate: false,
      }),
      key,
      users: 0,
      providers: new Set(),
    };
    pool.set(key, lease);
  }
  lease.users += 1;
  return lease;
}

export function releaseModelRuntime(lease: ModelRuntimeLease): void {
  lease.users -= 1;
  if (lease.users <= 0 && pool.get(lease.key) === lease) pool.delete(lease.key);
}

export function resetModelRuntimesForTest(): void {
  pool.clear();
}
