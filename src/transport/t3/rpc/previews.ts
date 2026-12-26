/* `preview.*`: the live browser previews of a thread. */

import { mapT3PreviewSnapshot, toWirePreviewViewport } from "../previews.ts";
import type { PreviewSession, PreviewViewportPreset } from "../../types";
import { asRecord } from "./session.ts";
import type { RpcSession } from "./session.ts";

export class PreviewRpc {
  private readonly rpc: RpcSession;

  constructor(rpc: RpcSession) {
    this.rpc = rpc;
  }

  async list(threadId: string): Promise<PreviewSession[]> {
    if (!threadId) return [];
    return this.rpc.request<PreviewSession[]>("preview.list", { threadId }, {
      timeoutMs: 6000,
      fallback: [],
      read: (value) => {
        const { sessions } = asRecord<{ sessions: unknown[] }>(value);
        return (Array.isArray(sessions) ? sessions : [])
          .map(mapT3PreviewSnapshot)
          .filter((s): s is PreviewSession => Boolean(s));
      }
    });
  }

  async open(threadId: string, url: string, viewport: PreviewViewportPreset = "desktop"): Promise<PreviewSession | null> {
    if (!threadId || !url.trim()) return null;
    return this.rpc.request<PreviewSession | null>(
      "preview.open",
      { threadId, url: url.trim(), viewport: toWirePreviewViewport(viewport), reveal: true },
      { timeoutMs: 8000, fallback: null, read: mapT3PreviewSnapshot }
    );
  }

  async resize(threadId: string, tabId: string, viewport: PreviewViewportPreset): Promise<PreviewSession | null> {
    if (!threadId || !tabId) return null;
    return this.rpc.request<PreviewSession | null>(
      "preview.resize",
      { threadId, tabId, viewport: toWirePreviewViewport(viewport) },
      { timeoutMs: 6000, fallback: null, read: mapT3PreviewSnapshot }
    );
  }

  async close(threadId: string, tabId?: string): Promise<boolean> {
    if (!threadId) return false;
    return this.rpc.request<boolean>(
      "preview.close",
      { threadId, ...(tabId ? { tabId } : {}) },
      { timeoutMs: 6000, fallback: false, read: () => true }
    );
  }
}
