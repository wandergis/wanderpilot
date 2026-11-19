import { createContext, useContext } from "react";

/** Workspace root for resolving relative media paths inside message markdown. */
export const WorkspaceCwdContext = createContext<string | undefined>(undefined);

export function useWorkspaceCwd(): string | undefined {
  return useContext(WorkspaceCwdContext);
}
