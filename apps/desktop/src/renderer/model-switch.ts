/**
 * Turning a failed model switch into a diagnostics entry.
 *
 * A model switch that fails used to produce exactly one thing: a toast. It
 * faded after a few seconds, and the diagnostics panel — the place someone
 * opens because "the model will not switch" — stayed empty. Model switching is
 * also the one path where a failure is easy to cause (a provider whose key is
 * missing, a gateway that is not running) and hard to describe after the fact,
 * so it needs a record that outlives the toast.
 *
 * Kept out of the runtime closure so the shape of that record can be tested.
 */
export interface ModelSwitchFailure {
  level: "error";
  /** Which subsystem failed. Without it the panel files the entry as "unknown". */
  source: "renderer";
  message: string;
  detail: string;
  context: Record<string, string>;
}

export function modelSwitchFailure(provider: string, id: string, error: unknown): ModelSwitchFailure {
  return {
    level: "error",
    source: "renderer",
    message: `Could not switch model to ${provider}/${id}`,
    detail: error instanceof Error ? error.message : String(error),
    context: { provider, model: id },
  };
}
