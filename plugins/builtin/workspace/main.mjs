export function activate(ctx) {
  const switchTo = async (path) => {
    await ctx.services.workspace.switch(path);
    return { toast: `Workspace · ${path}` };
  };

  ctx.commands.handle("workspace.switch", async ({ args }) => {
    const target = args?.trim();
    if (target) return switchTo(target);
    const picked = await ctx.services.workspace.pick();
    return picked ? switchTo(picked) : {};
  });

  ctx.commands.handle("workspace.open", async () => {
    const picked = await ctx.services.workspace.pick();
    return picked ? switchTo(picked) : {};
  });

  ctx.commands.handle("workspace.worktree", async ({ args }) => {
    const result = await ctx.services.workspace.worktree(args?.trim() || undefined);
    return { toast: `Worktree ${result.branch} · ${result.path}` };
  });
}
