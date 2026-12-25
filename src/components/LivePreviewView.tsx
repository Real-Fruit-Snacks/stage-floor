import { ActionLabel } from "./ActionLabel";
import { useEffect, useRef, useState } from "react";
import type {
  FloorAgent,
  PreviewSession,
  PreviewViewportPreset,
  TurnAttachment
} from "../transport/types";
import { RfsSelect } from "./RfsSelect";
import { sanitizePreviewUrl } from "../engine/preview-url";

export { sanitizePreviewUrl };

export interface AnnotationShape {
  id: string;
  tool: "box" | "arrow";
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  note?: string;
}

const VIEWPORT_META: Record<Exclude<PreviewViewportPreset, "fill">, { label: string; w: number; h: number }> = {
  desktop: { label: "Desktop 1440x900", w: 1440, h: 900 },
  tablet: { label: "Tablet 768x1024", w: 768, h: 1024 },
  mobile: { label: "Mobile 390x844", w: 390, h: 844 }
};

/**
 * Pure helper: composites a viewport region overlay PNG Data URL containing the preview frame metadata,
 * grid reference, and user-drawn highlight rectangles/arrows ready to attach to any agent turn.
 */
export function renderAnnotatedPreviewPng(opts: {
  url: string;
  viewport: PreviewViewportPreset;
  width: number;
  height: number;
  shapes: AnnotationShape[];
  note: string;
  isLight: boolean;
}): string {
  const cw = 960;
  const ch = 600;
  const canvas = document.createElement("canvas");
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext("2d");
  if (!ctx) return "";

  ctx.fillStyle = opts.isLight ? "#F5F7F9" : "#0D0F16";
  ctx.fillRect(0, 0, cw, ch);

  // Header bar
  ctx.fillStyle = opts.isLight ? "#E2E8F0" : "#151926";
  ctx.fillRect(0, 0, cw, 44);
  ctx.fillStyle = "#F06E2B";
  ctx.fillRect(0, 0, cw, 3);
  ctx.fillStyle = opts.isLight ? "#121417" : "#F2F3F7";
  ctx.font = '700 13px "Azeret Mono", Consolas, monospace';
  ctx.fillText(`STAGE FLOOR · REGION · ${opts.viewport.toUpperCase()} (${opts.width}x${opts.height})`, 14, 27);
  ctx.fillStyle = opts.isLight ? "#475569" : "#8FA4BC";
  ctx.font = '500 11px "Azeret Mono", Consolas, monospace';
  ctx.fillText(opts.url.slice(0, 62), 520, 27, cw - 534);

  // Viewport frame
  const padX = 28;
  const padY = 60;
  const fw = cw - padX * 2;
  const fh = ch - padY - 56;
  ctx.fillStyle = opts.isLight ? "#FFFFFF" : "#090B10";
  ctx.fillRect(padX, padY, fw, fh);
  ctx.strokeStyle = opts.isLight ? "#94A3B8" : "#2D364A";
  ctx.lineWidth = 2;
  ctx.strokeRect(padX, padY, fw, fh);

  // Subtle alignment grid inside frame
  ctx.strokeStyle = opts.isLight ? "rgba(18,20,23,0.06)" : "rgba(255,255,255,0.05)";
  ctx.lineWidth = 1;
  for (let gx = 1; gx < 6; gx++) {
    const x = padX + (fw / 6) * gx;
    ctx.beginPath();
    ctx.moveTo(x, padY);
    ctx.lineTo(x, padY + fh);
    ctx.stroke();
  }
  for (let gy = 1; gy < 4; gy++) {
    const y = padY + (fh / 4) * gy;
    ctx.beginPath();
    ctx.moveTo(padX, y);
    ctx.lineTo(padX + fw, y);
    ctx.stroke();
  }

  // Draw normalized annotation shapes (coordinates 0..1)
  opts.shapes.forEach((sh, idx) => {
    const x0 = padX + sh.x0 * fw;
    const y0 = padY + sh.y0 * fh;
    const x1 = padX + sh.x1 * fw;
    const y1 = padY + sh.y1 * fh;
    ctx.strokeStyle = "#F06E2B";
    ctx.lineWidth = 3;
    if (sh.tool === "box") {
      const rx = Math.min(x0, x1);
      const ry = Math.min(y0, y1);
      const rw = Math.max(8, Math.abs(x1 - x0));
      const rh = Math.max(8, Math.abs(y1 - y0));
      ctx.fillStyle = "rgba(240, 110, 43, 0.14)";
      ctx.fillRect(rx, ry, rw, rh);
      ctx.strokeRect(rx, ry, rw, rh);
    } else {
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
      const ang = Math.atan2(y1 - y0, x1 - x0);
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x1 - 14 * Math.cos(ang - 0.45), y1 - 14 * Math.sin(ang - 0.45));
      ctx.lineTo(x1 - 14 * Math.cos(ang + 0.45), y1 - 14 * Math.sin(ang + 0.45));
      ctx.closePath();
      ctx.fillStyle = "#F06E2B";
      ctx.fill();
    }
    // Callout badge number
    ctx.fillStyle = "#F06E2B";
    ctx.fillRect(x0 - 10, y0 - 10, 20, 20);
    ctx.fillStyle = "#121417";
    ctx.font = '700 11px "Azeret Mono", Consolas, monospace';
    ctx.fillText(String(idx + 1), x0 - 4, y0 + 4);
  });

  // Footer note
  ctx.fillStyle = opts.isLight ? "#121417" : "#F2F3F7";
  ctx.font = '600 12px "Azeret Mono", Consolas, monospace';
  const footer = opts.note.trim()
    ? `Note: ${opts.note.trim().slice(0, 110)}`
    : `${opts.shapes.length} annotation${opts.shapes.length === 1 ? "" : "s"} marked on ${opts.url}`;
  ctx.fillText(footer, 14, ch - 20);

  return canvas.toDataURL("image/png");
}

export function LivePreviewView({
  agents,
  selectedAgentId,
  isLight,
  isLiveConnected,
  onSelectAgent,
  onListPreviews,
  onOpenPreview,
  onResizePreview,
  onClosePreview,
  onSendAnnotatedToAgent,
  onToast
}: {
  agents: FloorAgent[];
  selectedAgentId: string | null;
  isLight: boolean;
  isLiveConnected: boolean;
  onSelectAgent: (id: string) => void;
  onListPreviews: (threadId: string) => Promise<PreviewSession[]>;
  onOpenPreview: (threadId: string, url: string, viewport: PreviewViewportPreset) => Promise<PreviewSession | null>;
  onResizePreview: (threadId: string, tabId: string, viewport: PreviewViewportPreset) => Promise<PreviewSession | null>;
  onClosePreview: (threadId: string, tabId?: string) => Promise<boolean>;
  onSendAnnotatedToAgent: (agentId: string, prompt: string, attachment: TurnAttachment) => void;
  onToast: (msg: string) => void;
}) {
  const nonSyntheticAgents = agents.filter((a) => a.id !== "ORCH-01" && a.id !== "FRONT-01");
  const selectableAgents = nonSyntheticAgents.length > 0 ? nonSyntheticAgents : agents;
  const activeAgent =
    selectableAgents.find((a) => a.id === selectedAgentId) ?? selectableAgents[0] ?? agents[0];
  const isSyntheticTarget = !activeAgent || activeAgent.id === "ORCH-01" || activeAgent.id === "FRONT-01";
  const [sessions, setSessions] = useState<PreviewSession[]>([]);
  const [activeTabId, setActiveTabId] = useState<string>("");
  const [urlInput, setUrlInput] = useState("http://127.0.0.1:4173");
  const [committedUrl, setCommittedUrl] = useState("http://127.0.0.1:4173");
  const [viewport, setViewport] = useState<Exclude<PreviewViewportPreset, "fill">>("desktop");
  const [iframeKey, setIframeKey] = useState(1);
  const [embedIframe, setEmbedIframe] = useState(false);

  // Annotation state
  const [annotateMode, setAnnotateMode] = useState(false);
  const [drawTool, setDrawTool] = useState<"box" | "arrow">("box");
  const [shapes, setShapes] = useState<AnnotationShape[]>([]);
  const [draftShape, setDraftShape] = useState<AnnotationShape | null>(null);
  const [note, setNote] = useState("");
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const onListPreviewsRef = useRef(onListPreviews);
  onListPreviewsRef.current = onListPreviews;

  const activeAgentId = activeAgent?.id;
  useEffect(() => {
    if (!activeAgentId) return;
    let cancelled = false;
    setActiveTabId("");
    setEmbedIframe(false);
    setShapes([]);
    setAnnotateMode(false);
    if (activeAgentId === "ORCH-01" || activeAgentId === "FRONT-01") {
      setSessions([]);
      return;
    }
    void onListPreviewsRef.current(activeAgentId).then((list) => {
      if (cancelled) return;
      setSessions(list);
      if (list[0]) {
        setActiveTabId(list[0].tabId);
        const safeUrl = sanitizePreviewUrl(list[0].url);
        if (safeUrl) {
          setUrlInput(safeUrl);
          setCommittedUrl(safeUrl);
        }
        if (list[0].viewport !== "fill") setViewport(list[0].viewport);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [activeAgentId]);

  const activeSession = sessions.find((s) => s.tabId === activeTabId) ?? sessions[0] ?? null;
  const rawActiveUrl = activeSession?.url || committedUrl;
  const safeActiveUrl = sanitizePreviewUrl(rawActiveUrl);
  const activeUrl = safeActiveUrl ?? "http://127.0.0.1:4173";
  const vpDims = VIEWPORT_META[viewport];

  const handleOpenUrl = async () => {
    if (!activeAgent || !urlInput.trim()) return;
    const safe = sanitizePreviewUrl(urlInput);
    if (!safe) {
      onToast("[!] blocked unsafe preview URL — only http:// and https:// URLs are allowed");
      return;
    }
    setUrlInput(safe);
    setCommittedUrl(safe);
    const created = isSyntheticTarget ? null : await onOpenPreview(activeAgent.id, safe, viewport);
    if (created) {
      setSessions((prev) => [created, ...prev.filter((s) => s.tabId !== created.tabId)]);
      setActiveTabId(created.tabId);
      setEmbedIframe(true);
      setIframeKey((k) => k + 1);
      onToast(`[ok] opened preview -> ${safe} (${viewport})`);
    } else {
      setEmbedIframe(true);
      setIframeKey((k) => k + 1);
      onToast(`[preview] loaded local iframe -> ${safe}`);
    }
  };

  const handleViewportChange = async (next: Exclude<PreviewViewportPreset, "fill">) => {
    setViewport(next);
    if (activeAgent && activeSession && !isSyntheticTarget) {
      const updated = await onResizePreview(activeAgent.id, activeSession.tabId, next);
      if (updated) {
        setSessions((prev) => prev.map((s) => (s.tabId === updated.tabId ? updated : s)));
      }
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!annotateMode || !overlayRef.current) return;
    const rect = overlayRef.current.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const ny = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    e.currentTarget.setPointerCapture(e.pointerId);
    setDraftShape({
      id: `ann-${Date.now()}`,
      tool: drawTool,
      x0: nx,
      y0: ny,
      x1: nx,
      y1: ny
    });
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draftShape || !overlayRef.current) return;
    const rect = overlayRef.current.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const ny = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    setDraftShape((prev) => (prev ? { ...prev, x1: nx, y1: ny } : null));
  };

  const handlePointerUp = () => {
    if (!draftShape) return;
    const dx = Math.abs(draftShape.x1 - draftShape.x0);
    const dy = Math.abs(draftShape.y1 - draftShape.y0);
    if (dx > 0.015 || dy > 0.015) {
      setShapes((prev) => [...prev, draftShape]);
    }
    setDraftShape(null);
  };

  const handleSendAnnotated = () => {
    if (!activeAgent) return;
    const dataUrl = renderAnnotatedPreviewPng({
      url: activeUrl,
      viewport,
      width: vpDims.w,
      height: vpDims.h,
      shapes,
      note,
      isLight
    });
    const attachment: TurnAttachment = {
      id: `att-prev-${Date.now()}`,
      name: `preview-${viewport}-${Date.now().toString(36).slice(-4)}.png`,
      mime: "image/png",
      sizeBytes: Math.round((dataUrl.length * 3) / 4),
      dataUrl
    };
    const regionLines =
      shapes.length > 0
        ? shapes
            .map((s, i) => {
              const x0 = Math.round(Math.min(s.x0, s.x1) * 100);
              const y0 = Math.round(Math.min(s.y0, s.y1) * 100);
              const x1 = Math.round(Math.max(s.x0, s.x1) * 100);
              const y1 = Math.round(Math.max(s.y0, s.y1) * 100);
              return s.tool === "box"
                ? `#${i + 1} box (${x0}%,${y0}% -> ${x1}%,${y1}%, ${Math.max(1, x1 - x0)}%x${Math.max(1, y1 - y0)}%)`
                : `#${i + 1} arrow (${Math.round(s.x0 * 100)}%,${Math.round(s.y0 * 100)}% -> ${Math.round(s.x1 * 100)}%,${Math.round(s.y1 * 100)}%)`;
            })
            .join("; ")
        : "(full viewport)";
    const prompt = [
      `[LIVE PREVIEW REGION OVERLAY · ${viewport.toUpperCase()} ${vpDims.w}x${vpDims.h}]`,
      `URL: ${activeUrl}`,
      `Marked Regions (normalized viewport %): ${shapes.length} — ${regionLines}`,
      `Attachment: Annotated viewport coordinate grid overlay (cross-origin iframe pixels are sandboxed).`,
      note.trim()
        ? `Operator Note: ${note.trim()}`
        : "Please inspect the target URL/viewport at the marked regions above and fix the highlighted UI area."
    ].join("\n");
    onSendAnnotatedToAgent(activeAgent.id, prompt, attachment);
    setShapes([]);
    setNote("");
    setAnnotateMode(false);
  };

  const renderedShapes = draftShape ? [...shapes, draftShape] : shapes;

  return (
    <div className="preview-shell" data-testid="live-preview-view">
      <div className="preview-toolbar">
        <div className="row" style={{ gap: 8, flexWrap: "wrap", flex: "1 1 340px", minWidth: 0 }}>
          <span className="rfs-badge b-beacon">
            <span className="k">[preview]</span> {isLiveConnected ? "T3 Code RPC" : "Sandbox"}
          </span>
          {activeAgent && (
            <RfsSelect
              ariaLabel="Target agent for preview"
              value={activeAgent.id}
              options={selectableAgents.map((a) => ({ value: a.id, label: `${a.name} · ${a.repo}`, hint: a.worktree }))}
              onChange={onSelectAgent}
              style={{ minWidth: 155 }}
            />
          )}
          <form
            className="row"
            style={{ flex: "1 1 200px", minWidth: 0, gap: 6 }}
            onSubmit={(e) => {
              e.preventDefault();
              void handleOpenUrl();
            }}
          >
            <input
              className="rfs-input mono"
              style={{ flex: 1, minWidth: 0, minHeight: "var(--studio-control)", fontSize: 12 }}
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              placeholder="http://127.0.0.1:4173"
              aria-label="Preview URL"
            />
            <button className="rfs-btn rfs-btn-primary rfs-btn-sm" type="submit">
              Open
            </button>
          </form>
        </div>

        <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
          <div className="rfs-seg" role="group" aria-label="Preview viewport preset">
            {(["desktop", "tablet", "mobile"] as const).map((vp) => (
              <button
                key={vp}
                type="button"
                aria-pressed={viewport === vp}
                className={`rfs-seg-btn ${viewport === vp ? "on" : ""}`}
                onClick={() => void handleViewportChange(vp)}
              >
                {vp === "desktop" ? "1440px" : vp === "tablet" ? "768px" : "390px"}
              </button>
            ))}
          </div>
          <button
            type="button"
            className={`rfs-btn rfs-btn-sm ${annotateMode ? "rfs-btn-primary" : ""}`}
            aria-pressed={annotateMode}
            onClick={() => setAnnotateMode((m) => !m)}
          >
            <ActionLabel labels={["Annotate Overlay", "Annotate: ON"]} current={annotateMode} />
          </button>
          {activeSession && activeAgent && (
            <button
              type="button"
              className="rfs-btn rfs-btn-sm rfs-btn-outline"
              onClick={async () => {
                if (!isSyntheticTarget) {
                  await onClosePreview(activeAgent.id, activeSession.tabId);
                }
                setSessions((prev) => prev.filter((s) => s.tabId !== activeSession.tabId));
                setEmbedIframe(false);
                onToast("[ok] closed preview tab");
              }}
            >
              Close Tab
            </button>
          )}
        </div>
      </div>

      <div className="preview-annotate-bar" data-testid="preview-annotate-bar" role="group" aria-label="Annotation tools">
        <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
          <button
            type="button"
            className={`rfs-btn rfs-btn-sm ${annotateMode && drawTool === "box" ? "rfs-btn-primary" : ""}`}
            aria-pressed={annotateMode && drawTool === "box"}
            onClick={() => { setDrawTool("box"); setAnnotateMode(true); }}
          >
            Box
          </button>
          <button
            type="button"
            className={`rfs-btn rfs-btn-sm ${annotateMode && drawTool === "arrow" ? "rfs-btn-primary" : ""}`}
            aria-pressed={annotateMode && drawTool === "arrow"}
            onClick={() => { setDrawTool("arrow"); setAnnotateMode(true); }}
          >
            Arrow
          </button>
          <button
            type="button"
            className="rfs-btn rfs-btn-sm rfs-btn-outline"
            disabled={shapes.length === 0}
            onClick={() => setShapes([])}
          >
            Clear ({shapes.length})
          </button>
        </div>
        <div className="row" style={{ gap: 6, flex: "1 1 220px", minWidth: 0, flexWrap: "wrap" }}>
          <input
            className="rfs-input"
            style={{ flex: "1 1 160px", minWidth: 0, minHeight: "var(--studio-control)", fontSize: 12 }}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Region note"
            aria-label="Annotation note for agent"
          />
          <button
            type="button"
            className="rfs-btn rfs-btn-horizon rfs-btn-sm"
            style={{ maxWidth: "100%", whiteSpace: "normal", textAlign: "center" }}
            onClick={handleSendAnnotated}
            disabled={!annotateMode || !activeAgent}
            title={`Send a region overlay to ${activeAgent?.name ?? "the selected agent"}`}
          >
            Send overlay
          </button>
        </div>
      </div>

      <div className="preview-stage">
        <div
          className={`preview-device-frame vp-${viewport}`}
          style={{
            maxWidth: viewport === "mobile" ? 390 : viewport === "tablet" ? 768 : "100%",
            aspectRatio: viewport === "mobile" ? "390 / 640" : viewport === "tablet" ? "768 / 640" : "16 / 10"
          }}
        >
          <div className="preview-device-chrome">
            <span className="mono" style={{ fontSize: 11 }}>
              {vpDims.label} · {activeSession?.status ?? "ready"}
            </span>
            <span className="mono mute" style={{ fontSize: 11, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {activeUrl}
            </span>
          </div>
          <div className="preview-viewport-body">
            {embedIframe && safeActiveUrl ? (
              <iframe
                key={iframeKey}
                src={safeActiveUrl}
                title={`Live Preview ${safeActiveUrl}`}
                className="preview-iframe"
                sandbox="allow-scripts allow-forms allow-popups"
                referrerPolicy="no-referrer"
              />
            ) : (
              <div className="preview-placeholder">
                <div className="rfs-badge b-steel" style={{ justifySelf: "center" }}>
                  <span className="k">[preview.{activeSession ? "ready" : "idle"}]</span> {vpDims.label}
                </div>
                <p className="mute" style={{ margin: 0, maxWidth: 440, textAlign: "center", fontSize: 12.5 }}>
                  Enter a local server address and choose <strong>Open</strong>. Use Box or Arrow to mark a region for <strong>{activeAgent?.name ?? "your agent"}</strong>.
                </p>
                <div className="row" style={{ gap: 8, justifyContent: "center", flexWrap: "wrap" }}>
                  <button type="button" className="rfs-btn rfs-btn-primary" title={urlInput} onClick={() => void handleOpenUrl()}>
                    Load preview
                  </button>
                  <button type="button" className="rfs-btn" onClick={() => setAnnotateMode(true)}>
                    Draw UI Annotation
                  </button>
                </div>
              </div>
            )}

            {/* Click-to-Annotate interactive SVG overlay */}
            <div
              ref={overlayRef}
              className={`preview-ann-overlay ${annotateMode ? "is-active" : ""}`}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              aria-hidden={!annotateMode}
            >
              <svg className="preview-ann-svg" viewBox="0 0 1000 1000" preserveAspectRatio="none">
                {renderedShapes.map((sh, idx) => {
                  const x0 = sh.x0 * 1000;
                  const y0 = sh.y0 * 1000;
                  const x1 = sh.x1 * 1000;
                  const y1 = sh.y1 * 1000;
                  const bx = Math.min(x0, x1);
                  const by = Math.min(y0, y1);
                  return sh.tool === "box" ? (
                    <g key={sh.id}>
                      <rect
                        x={bx}
                        y={by}
                        width={Math.max(8, Math.abs(x1 - x0))}
                        height={Math.max(8, Math.abs(y1 - y0))}
                        fill="rgba(240, 110, 43, 0.16)"
                        stroke="#F06E2B"
                        strokeWidth={4}
                      />
                      <rect x={bx + 4} y={by + 4} width={44} height={30} rx={4} fill="#F06E2B" />
                      <text x={bx + 12} y={by + 27} fill="#121417" fontSize="22" fontWeight="800">
                        #{idx + 1}
                      </text>
                    </g>
                  ) : (
                    <g key={sh.id}>
                      <line x1={x0} y1={y0} x2={x1} y2={y1} stroke="#F06E2B" strokeWidth={5} />
                      <circle cx={x1} cy={y1} r={9} fill="#F06E2B" />
                      <rect x={Math.max(4, x0 - 20)} y={Math.max(4, y0 - 32)} width={44} height={30} rx={4} fill="#F06E2B" />
                      <text x={Math.max(12, x0 - 12)} y={Math.max(27, y0 - 9)} fill="#121417" fontSize="22" fontWeight="800">
                        #{idx + 1}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
