export interface NotificationPolicy {
  enabled: boolean;
  onlyWhenUnfocused: boolean;
  focused: boolean;
  minimized: boolean;
}

/**
 * Desktop notifications only exist for turns that finished while the user was
 * elsewhere. Staying in the window means the transcript already answered.
 */
export function shouldNotifyTurnEnd(policy: NotificationPolicy): boolean {
  if (!policy.enabled) return false;
  if (policy.onlyWhenUnfocused) return !policy.focused || policy.minimized;
  return true;
}

export function turnEndNotification(input: {
  sessionName?: string;
  projectName?: string;
  status: "idle" | "error";
  excerpt?: string;
}): { title: string; body: string } {
  const title = input.status === "error" ? "Pi hit an error" : "Pi finished";
  const name = input.sessionName?.trim();
  const project = input.projectName?.trim();
  const who = name ? `${name}${project ? ` · ${project}` : ""}` : "";
  const excerpt = input.excerpt?.replace(/\s+/g, " ").trim().slice(0, 140);
  const body = excerpt
    ? `${who ? `${who}: ` : ""}${excerpt}`
    : who
      ? `${who} is ready`
      : "Your conversation is ready";
  return { title, body };
}
