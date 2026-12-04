import { Component, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import type { PanelApi } from "./types";

class Boundary extends Component<{ children: ReactNode }, { error: string | null }> {
  state = { error: null as string | null };

  static getDerivedStateFromError(error: unknown) {
    return { error: error instanceof Error ? error.message : String(error) };
  }

  render() {
    if (this.state.error) {
      return (
        <div className="sd-root sd-fatal">
          <div className="sd-fatal-body">
            <strong>面板崩溃了</strong>
            <p>{this.state.error}</p>
            <button type="button" className="sd-btn" onClick={() => this.setState({ error: null })}>
              重试
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export function mount(root: HTMLElement, api: PanelApi) {
  const host = document.createElement("div");
  host.style.cssText = "display:flex;flex-direction:column;height:100%;min-height:0";
  root.appendChild(host);
  const react = createRoot(host);
  react.render(
    <Boundary>
      <App api={api} />
    </Boundary>,
  );
  return () => {
    react.unmount();
    host.remove();
  };
}
