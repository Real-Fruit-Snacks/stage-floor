import { Component, StrictMode, type ErrorInfo, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import "./styles/rfs.css";
import "../docs/assets/rfs-motion.js";
import "./styles/app.css";
import "./styles/directory.css";
import App from "./App";
import { DestructiveDialog } from "./components/Modals";
import { clearPersistedWorkspace } from "./engine/persistence";

class StudioErrorBoundary extends Component<
  { children: ReactNode },
  { hasError: boolean; message: string; confirmReset: boolean }
> {
  constructor(props: { children: ReactNode }) {
    super(props);
    this.state = { hasError: false, message: "", confirmReset: false };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error?.message || String(error) };
  }

  componentDidCatch(_error: Error, _info: ErrorInfo) {
    // Error is displayed in the recovery screen below.
  }

  render() {
    if (!this.state.hasError) return this.props.children;
    return (
      <div
        style={{
          minHeight: "100dvh",
          display: "grid",
          placeItems: "center",
          padding: 20,
          background: "var(--rfs-bg)",
          color: "var(--rfs-text)"
        }}
      >
        <div className="rfs-card" style={{ maxWidth: 460, width: "100%" }}>
          <div className="rfs-card-head">
            <h1 className="rfs-card-title">Recover Stage Floor</h1>
            <span className="rfs-badge b-fail">
              <span className="k">[!]</span> render fault
            </span>
          </div>
          <div className="rfs-card-body" style={{ display: "grid", gap: 12 }}>
            <p className="mute" style={{ margin: 0, fontSize: 13 }}>
              Stage Floor couldn’t display the workspace. Try reloading first. A reset removes your saved local data.
            </p>
            <div
              className="mono"
              style={{
                padding: 8,
                fontSize: 11,
                background: "var(--rfs-code-bg)",
                border: "1px solid var(--rfs-line)",
                borderRadius: 4,
                wordBreak: "break-word"
              }}
            >
              {this.state.message}
            </div>
            <div className="row" style={{ gap: 8, justifyContent: "flex-end" }}>
              <button
                type="button"
                className="rfs-btn rfs-btn-outline"
                onClick={() => window.location.reload()}
              >
                Reload
              </button>
              <button
                type="button"
                className="rfs-btn rfs-btn-fault"
                onClick={() => this.setState({ confirmReset: true })}
              >
                Reset and reload…
              </button>
              <DestructiveDialog
                request={this.state.confirmReset ? {
                  title: "Reset the local workspace?",
                  body: "This removes saved tasks, notes, server profiles and preferences from this device.",
                  confirmLabel: "Reset and reload",
                  still: null,
                  onConfirm: () => {
                    clearPersistedWorkspace();
                    window.location.reload();
                  }
                } : null}
                onClose={() => this.setState({ confirmReset: false })}
              />
            </div>
          </div>
        </div>
      </div>
    );
  }
}

if (
  import.meta.env.PROD &&
  typeof window !== "undefined" &&
  !("__TAURI_INTERNALS__" in window) &&
  "serviceWorker" in navigator &&
  (window.location.protocol === "https:" || window.location.hostname === "127.0.0.1" || window.location.hostname === "localhost")
) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  });
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <StudioErrorBoundary>
      <App />
    </StudioErrorBoundary>
  </StrictMode>
);
