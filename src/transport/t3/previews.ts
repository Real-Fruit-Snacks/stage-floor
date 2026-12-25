/* Live preview sessions. */

import type { PreviewSession, PreviewViewportPreset } from "../types";

export function toWirePreviewViewport(preset: PreviewViewportPreset = "desktop"): Record<string, unknown> {
  if (preset === "fill") return { _tag: "fill" };
  if (preset === "tablet") return { _tag: "freeform", width: 768, height: 1024 };
  if (preset === "mobile") return { _tag: "freeform", width: 390, height: 844 };
  return { _tag: "freeform", width: 1440, height: 900 };
}

export function mapT3PreviewSnapshot(raw: unknown): PreviewSession | null {
  if (!raw || typeof raw !== "object") return null;
  const rec = raw as Record<string, unknown>;
  const threadId = typeof rec.threadId === "string" ? rec.threadId : "";
  const tabId = typeof rec.tabId === "string" ? rec.tabId : "default";
  if (!threadId) return null;
  const nav = (rec.navStatus && typeof rec.navStatus === "object" ? rec.navStatus : {}) as Record<string, unknown>;
  const navTag = String(nav._tag ?? "Idle");
  const status: PreviewSession["status"] =
    navTag === "Success" ? "ready" : navTag === "Loading" ? "loading" : navTag === "LoadFailed" ? "failed" : "idle";
  const url = typeof nav.url === "string" ? nav.url : typeof rec.url === "string" ? rec.url : "";
  const title = typeof nav.title === "string" ? nav.title : undefined;
  const error = navTag === "LoadFailed" && typeof nav.description === "string" ? nav.description : undefined;
  const vp = (rec.viewport && typeof rec.viewport === "object" ? rec.viewport : {}) as Record<string, unknown>;
  const width = typeof vp.width === "number" ? vp.width : undefined;
  const height = typeof vp.height === "number" ? vp.height : undefined;
  let viewport: PreviewViewportPreset = "desktop";
  if (vp._tag === "fill") viewport = "fill";
  else if (width && width <= 480) viewport = "mobile";
  else if (width && width <= 900) viewport = "tablet";
  return {
    threadId,
    tabId,
    url,
    title,
    status,
    error,
    viewport,
    width,
    height,
    colorScheme: rec.colorScheme === "light" || rec.colorScheme === "dark" || rec.colorScheme === "system" ? rec.colorScheme : undefined,
    updatedAt: typeof rec.updatedAt === "string" ? rec.updatedAt : undefined
  };
}
