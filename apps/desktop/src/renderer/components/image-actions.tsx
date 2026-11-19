import { Download, ExternalLink, FolderOpen } from "lucide-react";
import type { Translator } from "@pi-workbench/plugin-api";
import { invoke } from "../bridge";
import type { LightboxAction } from "./ImageLightbox";

/** File operations shared by every image viewer that knows a disk path. */
export function imageFileActions(t: Translator, path: string): LightboxAction[] {
  const run = (method: string) => () => {
    void invoke(method, path).catch((error: unknown) =>
      invoke("ui:toast", error instanceof Error ? error.message : String(error), "error"),
    );
  };
  return [
    {
      key: "save",
      label: t("chat.turnResult.saveCopy"),
      icon: <Download size={13} />,
      iconOnly: true,
      onClick: run("files:save-copy"),
    },
    {
      key: "reveal",
      label: t("chat.turnResult.reveal"),
      icon: <FolderOpen size={13} />,
      iconOnly: true,
      onClick: run("files:reveal"),
    },
    {
      key: "external",
      label: t("chat.turnResult.openExternal"),
      icon: <ExternalLink size={13} />,
      iconOnly: true,
      onClick: run("files:open-external"),
    },
  ];
}
