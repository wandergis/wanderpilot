/**
 * Context provider for the workspace: `@` searches workspace paths and
 * resolves the chosen one to its current contents.
 */
export function createProvider(api) {
  let paths;

  const loadPaths = async () => {
    if (!paths) {
      const tree = await api.services.files.tree();
      paths = tree.filter((path) => !path.endsWith("/"));
    }
    return paths;
  };

  const suggestion = (path) => ({
    id: path,
    label: path.split("/").pop(),
    detail: path,
    kind: "file",
  });

  const isDotFile = (path) => (path.split("/").pop() ?? "").startsWith(".");
  const depth = (path) => path.split("/").length;

  const score = (path, query) => {
    const lower = path.toLowerCase();
    const name = lower.split("/").pop();
    if (name === query) return 0;
    if (name.startsWith(query)) return 1;
    if (name.includes(query)) return 2;
    if (lower.includes(query)) return 3;
    return -1;
  };

  return {
    async search(query) {
      const list = await loadPaths();
      const needle = query.trim().toLowerCase();
      if (!needle) {
        // Empty `@` browses the workspace: shallow project files first, config
        // dotfiles left out (they are setting files, not attachable content).
        return list
          .filter((path) => !isDotFile(path))
          .sort((a, b) => depth(a) - depth(b) || a.length - b.length)
          .slice(0, 8)
          .map(suggestion);
      }
      return list
        .map((path) => ({ path, rank: score(path, needle) }))
        .filter((entry) => entry.rank >= 0)
        .sort((a, b) => a.rank - b.rank || a.path.length - b.path.length)
        .slice(0, 8)
        .map(({ path }) => suggestion(path));
    },

    async resolve(id) {
      const file = await api.services.files.read(id);
      return {
        label: file.relativePath,
        text: file.content ?? `[${file.kind} file: ${file.name}]`,
      };
    },
  };
}
