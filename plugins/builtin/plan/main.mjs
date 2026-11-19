/**
 * The plan is produced by the bundled `todo` package, so this plugin only owns
 * the conversation card and the floating dock. Keeping an activate export makes
 * older installs load the same module without registering a duplicate tool.
 */
export function activate() {}
