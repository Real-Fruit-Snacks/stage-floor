import type { DestructiveRequest } from "./Modals";
import { useEffect, useRef, useState } from "react";
import { DESKS, VH, VW } from "../engine/collision";
import {
  BULLPEN_SAFE_BOUNDS,
  FLOOR_LAYOUT_PRESETS,
  validateDeskPosition
} from "../engine/floor-layout";
import type {
  AgentAppearance,
  FloorAgent,
  FloorLayoutOverride,
  HairStyle,
  SkyMode
} from "../transport/types";
import { AgentPortrait } from "./AgentPortrait";
import { RfsSelect } from "./RfsSelect";

const HAIR_STYLES: Array<{ id: HairStyle; label: string }> = [
  { id: "part", label: "Side Part" },
  { id: "bob", label: "Studio Bob" },
  { id: "curly", label: "Curly" },
  { id: "pony", label: "Ponytail" },
  { id: "cap", label: "Cap" },
  { id: "messy", label: "Messy" }
];

const HAIR_SWATCHES = [
  { name: "Obsidian", base: "#261C2C", hi: "#4D3B59", sh: "#15101A" },
  { name: "Carbon", base: "#1D1B22", hi: "#3E3A47", sh: "#111015" },
  { name: "Espresso", base: "#3A241B", hi: "#664232", sh: "#241510" },
  { name: "Chestnut", base: "#823D22", hi: "#B55D3A", sh: "#522412" },
  { name: "Copper", base: "#8D351E", hi: "#BF5234", sh: "#591E0F" },
  { name: "Amber", base: "#A97535", hi: "#D19A52", sh: "#734B1D" },
  { name: "Silver", base: "#8D96A6", hi: "#C1CAD8", sh: "#59606E" },
  { name: "Plum", base: "#472C54", hi: "#724885", sh: "#2A1833" }
];

const SKIN_SWATCHES = [
  { name: "Ivory", base: "#F6D4B8", hi: "#FFE7D2", sh: "#D6A885" },
  { name: "Porcelain", base: "#FADAC2", hi: "#FFEDE0", sh: "#DCA986" },
  { name: "Peach", base: "#F4C9A4", hi: "#FFE0C4", sh: "#D49E74" },
  { name: "Warm Peach", base: "#EEC2A0", hi: "#FFD9BC", sh: "#C9936D" },
  { name: "Warm Tan", base: "#DCA078", hi: "#F0BA95", sh: "#B57952" },
  { name: "Caramel", base: "#B2744C", hi: "#CC8E64", sh: "#875232" },
  { name: "Umber", base: "#73462F", hi: "#945F44", sh: "#4F2D1C" }
];

const SHIRT_SWATCHES = [
  { name: "Steel Navy", base: "#1F547A", hi: "#3579A8", sh: "#133650", accent: "#F06E2B" },
  { name: "Beacon Rust", base: "#C84D12", hi: "#F06E2B", sh: "#8E3308", accent: "#74B8E8" },
  { name: "Midnight Slate", base: "#2C3E52", hi: "#486482", sh: "#1B2836", accent: "#FFC247" },
  { name: "Emerald Lab", base: "#1B6B4F", hi: "#2F9672", sh: "#114634", accent: "#FFC247" },
  { name: "Carbon Slate", base: "#3A3F50", hi: "#575F78", sh: "#242834", accent: "#F06E2B" },
  { name: "Burgundy", base: "#5E2D3D", hi: "#8A445B", sh: "#3D1B26", accent: "#74B8E8" },
  { name: "Ochre Gold", base: "#9C6B19", hi: "#C78D28", sh: "#6B470D", accent: "#1F547A" }
];

export function StudioDesignerModal({
  open,
  isLight,
  agents,
  activeRepo,
  initialAgentId,
  skyMode,
  currentLayout,
  onSaveAppearance,
  onConfirm,
  onResetAppearance,
  onSaveFloorLayout,
  onChangeSkyMode,
  onClose
}: {
  open: boolean;
  isLight: boolean;
  agents: FloorAgent[];
  activeRepo: string;
  initialAgentId?: string | null;
  skyMode: SkyMode;
  currentLayout?: FloorLayoutOverride;
  onSaveAppearance: (agentId: string, appearance: AgentAppearance) => void;
  onConfirm: (request: DestructiveRequest) => void;
  onResetAppearance: (agentId: string) => AgentAppearance | void;
  onSaveFloorLayout: (repo: string, layout: FloorLayoutOverride | null) => void;
  onChangeSkyMode: (mode: SkyMode) => void;
  onClose: () => void;
}) {
  const dlgRef = useRef<HTMLDialogElement | null>(null);
  const mapRef = useRef<HTMLDivElement | null>(null);
  const [tab, setTab] = useState<"wardrobe" | "layout">("wardrobe");
  const [selectedAgentId, setSelectedAgentId] = useState<string>(initialAgentId || agents[0]?.id || "");
  const [draftApp, setDraftApp] = useState<AgentAppearance | null>(null);
  const [deskPositions, setDeskPositions] = useState<Record<string, { x: number; y: number }>>({});
  const [draggingDeskId, setDraggingDeskId] = useState<string | null>(null);

  useEffect(() => {
    const dlg = dlgRef.current;
    if (!dlg) return;
    if (open && !dlg.open) {
      const targetId = (initialAgentId && agents.some((a) => a.id === initialAgentId) ? initialAgentId : agents[0]?.id) || "";
      setSelectedAgentId(targetId);
      const ag = agents.find((a) => a.id === targetId);
      setDraftApp(ag ? { ...ag.appearance } : null);
      const basePositions: Record<string, { x: number; y: number }> = {};
      for (const d of DESKS) {
        const ov = currentLayout?.deskPositions?.[d.id];
        basePositions[d.id] = ov ? validateDeskPosition(ov.x, ov.y) : { x: d.seatX, y: d.seatY };
      }
      setDeskPositions(basePositions);
      dlg.showModal();
    } else if (!open && dlg.open) {
      dlg.close();
    }
  }, [open, initialAgentId, agents, currentLayout]);

  const activeAgent = agents.find((a) => a.id === selectedAgentId) ?? agents[0];

  const handleSelectAgent = (id: string) => {
    setSelectedAgentId(id);
    const ag = agents.find((a) => a.id === id);
    if (ag) setDraftApp({ ...ag.appearance });
  };

  const handleMapPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingDeskId || !mapRef.current) return;
    const rect = mapRef.current.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const vx = ((e.clientX - rect.left) / rect.width) * VW;
    const vy = ((e.clientY - rect.top) / rect.height) * VH;
    const safe = validateDeskPosition(vx, vy);
    setDeskPositions((prev) => ({ ...prev, [draggingDeskId]: safe }));
  };

  const handleMapPointerUp = () => {
    setDraggingDeskId(null);
  };

  return (
    <dialog
      ref={dlgRef}
      className="rfs-dialog"
      aria-label="Studio designer"
      style={{ width: "min(680px, calc(100vw - 24px))" }}
      data-testid="studio-designer-modal"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <div className="rfs-dialog-bar" aria-hidden="true" />
      <div className="rfs-dialog-body" style={{ gap: 12 }}>
        <div className="row" style={{ justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
          <div>
            <h2 className="rfs-dialog-title">Studio designer</h2>
            <span className="mono mute" style={{ fontSize: 11 }}>
              Customize pixel-art crew wardrobes, reposition bullpen bays, and set real-time sky lighting
            </span>
          </div>
          <div className="rfs-seg" role="tablist" aria-label="Designer tabs">
            <button
              type="button"
              role="tab"
              aria-selected={tab === "wardrobe"}
              className={`rfs-seg-btn ${tab === "wardrobe" ? "on" : ""}`}
              onClick={() => setTab("wardrobe")}
            >
              Crew Wardrobe
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "layout"}
              className={`rfs-seg-btn ${tab === "layout" ? "on" : ""}`}
              onClick={() => setTab("layout")}
            >
              Floor Layout &amp; Sky
            </button>
          </div>
        </div>

        {tab === "wardrobe" && activeAgent && draftApp && (
          <div className="designer-wardrobe-grid">
            <div className="designer-preview-col">
              <RfsSelect
                ariaLabel="Select crew member to style"
                value={activeAgent.id}
                options={agents.map((a) => ({ value: a.id, label: `${a.name} (${a.repo})`, hint: a.tier }))}
                onChange={handleSelectAgent}
                style={{ width: "100%", minWidth: 0 }}
              />
              <div className="designer-portrait-stage">
                <AgentPortrait appearance={draftApp} size={96} isLight={isLight} />
                <strong className="mono" style={{ fontSize: 12 }}>{activeAgent.name}</strong>
                <span className="mono mute" style={{ fontSize: 11 }}>{activeAgent.worktree}</span>
              </div>
              <div className="row" style={{ gap: 6, flexWrap: "wrap", justifyContent: "center" }}>
                <label className="row" style={{ gap: 5, fontSize: 11, cursor: "pointer" }}>
                  <input
                    type="checkbox"
                    className="rfs-switch"
                    checked={draftApp.glasses}
                    onChange={(e) => setDraftApp({ ...draftApp, glasses: e.target.checked })}
                  />
                  <span>Glasses</span>
                </label>
                <label className="row" style={{ gap: 5, fontSize: 11, cursor: "pointer" }}>
                  <input
                    type="checkbox"
                    className="rfs-switch"
                    checked={draftApp.headset}
                    onChange={(e) => setDraftApp({ ...draftApp, headset: e.target.checked })}
                  />
                  <span>Headset</span>
                </label>
              </div>
            </div>

            <div style={{ display: "grid", gap: 10 }}>
              <div>
                <div className="mono mute" style={{ fontSize: 11, marginBottom: 4 }}>HAIR STYLE</div>
                <div className="row" style={{ gap: 5, flexWrap: "wrap" }}>
                  {HAIR_STYLES.map((hs) => (
                    <button
                      key={hs.id}
                      type="button"
                      className={`rfs-btn rfs-btn-sm ${draftApp.hairStyle === hs.id ? "rfs-btn-primary" : ""}`}
                      onClick={() => setDraftApp({ ...draftApp, hairStyle: hs.id })}
                    >
                      {hs.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="mono mute" style={{ fontSize: 11, marginBottom: 5 }}>
                  HAIR COLOR · {HAIR_SWATCHES.find((sw) => sw.base.toLowerCase() === draftApp.hair.toLowerCase())?.name ?? "Custom"}
                </div>
                <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                  {HAIR_SWATCHES.map((sw) => (
                    <button
                      key={sw.name}
                      type="button"
                      className={`swatch-btn ${draftApp.hair.toLowerCase() === sw.base.toLowerCase() ? "is-on" : ""}`}
                      style={{ background: sw.base }}
                      title={sw.name}
                      aria-label={`Hair color ${sw.name}`}
                      aria-pressed={draftApp.hair.toLowerCase() === sw.base.toLowerCase()}
                      onClick={() => setDraftApp({ ...draftApp, hair: sw.base, hairHi: sw.hi, hairSh: sw.sh })}
                    />
                  ))}
                </div>
              </div>

              <div>
                <div className="mono mute" style={{ fontSize: 11, marginBottom: 5 }}>
                  SKIN TONE · {SKIN_SWATCHES.find((sw) => sw.base.toLowerCase() === draftApp.skin.toLowerCase())?.name ?? "Custom"}
                </div>
                <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                  {SKIN_SWATCHES.map((sw) => (
                    <button
                      key={sw.name}
                      type="button"
                      className={`swatch-btn ${draftApp.skin.toLowerCase() === sw.base.toLowerCase() ? "is-on" : ""}`}
                      style={{ background: sw.base }}
                      title={sw.name}
                      aria-label={`Skin tone ${sw.name}`}
                      aria-pressed={draftApp.skin.toLowerCase() === sw.base.toLowerCase()}
                      onClick={() => setDraftApp({ ...draftApp, skin: sw.base, skinHi: sw.hi, skinSh: sw.sh })}
                    />
                  ))}
                </div>
              </div>

              <div>
                <div className="mono mute" style={{ fontSize: 11, marginBottom: 5 }}>
                  STUDIO UNIFORM · {SHIRT_SWATCHES.find((sw) => sw.base.toLowerCase() === draftApp.shirt.toLowerCase())?.name ?? "Custom"}
                </div>
                <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                  {SHIRT_SWATCHES.map((sw) => (
                    <button
                      key={sw.name}
                      type="button"
                      className={`swatch-btn ${draftApp.shirt.toLowerCase() === sw.base.toLowerCase() ? "is-on" : ""}`}
                      style={{ background: sw.base, borderColor: sw.accent }}
                      title={sw.name}
                      aria-label={`Shirt color ${sw.name}`}
                      aria-pressed={draftApp.shirt.toLowerCase() === sw.base.toLowerCase()}
                      onClick={() =>
                        setDraftApp({
                          ...draftApp,
                          shirt: sw.base,
                          shirtHi: sw.hi,
                          shirtSh: sw.sh,
                          accent: sw.accent
                        })
                      }
                    />
                  ))}
                </div>
              </div>

              <div className="rfs-dialog-actions" style={{ justifyContent: "space-between", marginTop: 4 }}>
                <button
                  type="button"
                  className="rfs-btn rfs-btn-outline"
                  onClick={() => onConfirm({
                    title: "Reset this character?",
                    body: `Restore the default clothes, hair and colors for ${activeAgent.name}.`,
                    confirmLabel: "Reset appearance",
                    onConfirm: () => {
                      const restored = onResetAppearance(activeAgent.id);
                      if (restored) setDraftApp({ ...restored });
                    }
                  })}
                >
                  Reset Look
                </button>
                <div className="row" style={{ gap: 8 }}>
                  <button type="button" className="rfs-btn rfs-btn-outline" onClick={onClose}>
                    Close
                  </button>
                  <button
                    type="button"
                    className="rfs-btn rfs-btn-horizon"
                    onClick={() => {
                      onSaveAppearance(activeAgent.id, draftApp);
                      onClose();
                    }}
                  >
                    Save Wardrobe
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {tab === "layout" && (
          <div style={{ display: "grid", gap: 10 }}>
            <div className="row" style={{ justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
              <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                <span className="mono mute" style={{ fontSize: 11 }}>SKY CLOCK:</span>
                {(
                  [
                    ["auto", "Auto (Local Clock)"],
                    ["studio", "Studio Day"],
                    ["loft", "Dawn Loft"],
                    ["bridge", "Dusk Bridge"],
                    ["bunker", "Night Bunker"]
                  ] as const
                ).map(([m, label]) => (
                  <button
                    key={m}
                    type="button"
                    className={`rfs-btn rfs-btn-sm ${skyMode === m ? "rfs-btn-primary" : ""}`}
                    onClick={() => onChangeSkyMode(m)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
              <span className="mono mute" style={{ fontSize: 11 }}>PRESETS ({activeRepo}):</span>
              {FLOOR_LAYOUT_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  className="rfs-btn rfs-btn-sm"
                  title={preset.hint}
                  onClick={() => setDeskPositions({ ...preset.deskPositions })}
                >
                  {preset.label}
                </button>
              ))}
            </div>

            <div
              ref={mapRef}
              className="floor-designer-map"
              onPointerMove={handleMapPointerMove}
              onPointerUp={handleMapPointerUp}
              onPointerLeave={handleMapPointerUp}
              aria-label="Interactive bullpen desk layout editor"
            >
              <div className="floor-designer-room" style={{ left: "3%", top: "6%", width: "44%", height: "38%" }}>
                <span className="mono mute floor-designer-room-lbl">DIRECTOR SUITE (ORCH-01)</span>
              </div>
              <div className="floor-designer-room" style={{ left: "50%", top: "6%", width: "47%", height: "38%" }}>
                <span className="mono mute floor-designer-room-lbl">CONFERENCE WAR ROOM</span>
              </div>
              <div className="floor-designer-room is-utility" style={{ left: "61%", top: "51%", width: "36%", height: "34%" }}>
                <span className="mono mute floor-designer-room-lbl">PRINTER &amp; LOUNGE</span>
              </div>
              <span className="mono mute floor-designer-landmark" style={{ bottom: 5, left: "50%", transform: "translateX(-50%)" }}>
                SOUTH CORRIDOR
              </span>
              <div
                className="floor-designer-safezone"
                style={{
                  left: `${(BULLPEN_SAFE_BOUNDS.minX / VW) * 100}%`,
                  top: `${(BULLPEN_SAFE_BOUNDS.minY / VH) * 100}%`,
                  width: `${((BULLPEN_SAFE_BOUNDS.maxX - BULLPEN_SAFE_BOUNDS.minX) / VW) * 100}%`,
                  height: `${((BULLPEN_SAFE_BOUNDS.maxY - BULLPEN_SAFE_BOUNDS.minY) / VH) * 100}%`
                }}
              >
                <span className="mono mute floor-designer-safezone-lbl">WALKABLE BULLPEN ZONE (DRAG BAYS)</span>
              </div>
              {DESKS.map((desk, i) => {
                const pos = deskPositions[desk.id] ?? { x: desk.seatX, y: desk.seatY };
                return (
                  <button
                    key={desk.id}
                    type="button"
                    className={`floor-designer-bay ${draggingDeskId === desk.id ? "is-dragging" : ""}`}
                    style={{
                      left: `${(pos.x / VW) * 100}%`,
                      top: `${(pos.y / VH) * 100}%`
                    }}
                    onPointerDown={(e) => {
                      e.currentTarget.setPointerCapture(e.pointerId);
                      setDraggingDeskId(desk.id);
                    }}
                    title={`Drag Bay ${i + 1} (${pos.x}, ${pos.y})`}
                  >
                    B{i + 1}
                  </button>
                );
              })}
            </div>

            <div className="rfs-dialog-actions" style={{ justifyContent: "space-between" }}>
              <button
                type="button"
                className="rfs-btn rfs-btn-outline"
                onClick={() => onConfirm({
                  title: "Reset the floor layout?",
                  body: `Return the desks in ${activeRepo} to their original positions.`,
                  confirmLabel: "Reset layout",
                  onConfirm: () => {
                    onSaveFloorLayout(activeRepo, null);
                    onClose();
                  }
                })}
              >
                Reset Suite Layout
              </button>
              <div className="row" style={{ gap: 8 }}>
                <button type="button" className="rfs-btn rfs-btn-outline" onClick={onClose}>
                  Cancel
                </button>
                <button
                  type="button"
                  className="rfs-btn rfs-btn-horizon"
                  onClick={() => {
                    onSaveFloorLayout(activeRepo, { deskPositions });
                    onClose();
                  }}
                >
                  Save Floor Layout
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </dialog>
  );
}
