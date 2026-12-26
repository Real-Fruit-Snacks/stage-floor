import { memo, useMemo, useSyncExternalStore } from "react";
import type { AgentAppearance } from "../transport/types";
import { drawTallCrewPortrait, PORTRAIT_CROP } from "../engine/sprites-tall";

interface Props {
  appearance: AgentAppearance;
  size?: number;
  isLight: boolean;
  className?: string;
}

/** Exact 1:1 physical canvas pixel size so browser CSS never resamples integer pixel art unevenly. */
export function computePortraitBackingSize(cssSize: number, dpr: number): number {
  const safeDpr = Math.min(Math.max(dpr || 1, 1), 3);
  return Math.max(PORTRAIT_CROP.sw, Math.round(cssSize * safeDpr));
}

const MAX_PORTRAIT_CACHE = 160;
const portraitCache = new Map<string, string>();
let scratchCanvas: HTMLCanvasElement | null = null;

function portraitCacheKey(appearance: AgentAppearance, px: number, isLight: boolean): string {
  return [
    px,
    isLight ? 1 : 0,
    appearance.hairStyle,
    appearance.hair,
    appearance.hairHi,
    appearance.hairSh,
    appearance.skin,
    appearance.skinHi,
    appearance.skinSh,
    appearance.shirt,
    appearance.shirtHi,
    appearance.shirtSh,
    appearance.accent,
    appearance.pants,
    appearance.glasses ? 1 : 0,
    appearance.headset ? 1 : 0
  ].join("|");
}

function renderCachedPortraitDataUrl(appearance: AgentAppearance, px: number, isLight: boolean): string {
  const key = portraitCacheKey(appearance, px, isLight);
  const cached = portraitCache.get(key);
  if (cached) {
    // Refresh LRU order
    portraitCache.delete(key);
    portraitCache.set(key, cached);
    return cached;
  }
  if (typeof document === "undefined") return "";
  if (!scratchCanvas) {
    scratchCanvas = document.createElement("canvas");
  }
  if (scratchCanvas.width !== px || scratchCanvas.height !== px) {
    scratchCanvas.width = px;
    scratchCanvas.height = px;
  }
  drawTallCrewPortrait(scratchCanvas, appearance, isLight);
  const dataUrl = scratchCanvas.toDataURL("image/png");
  if (portraitCache.size >= MAX_PORTRAIT_CACHE) {
    const oldest = portraitCache.keys().next().value;
    if (oldest !== undefined) portraitCache.delete(oldest);
  }
  portraitCache.set(key, dataUrl);
  return dataUrl;
}

/** Zooming the page, or moving the window to another screen, changes the pixel ratio and sends a resize event. */
function onResize(listener: () => void): () => void {
  window.addEventListener("resize", listener);
  return () => window.removeEventListener("resize", listener);
}

const readPixelRatio = () => window.devicePixelRatio || 1;

export const AgentPortrait = memo(function AgentPortrait({ appearance, size = 28, isLight, className }: Props) {
  const dpr = useSyncExternalStore(onResize, readPixelRatio);
  const px = computePortraitBackingSize(size, dpr);
  const src = useMemo(
    () => renderCachedPortraitDataUrl(appearance, px, isLight),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- callers pass a new object with the same colors
    [
      px,
      isLight,
      appearance.hairStyle,
      appearance.hair,
      appearance.hairHi,
      appearance.hairSh,
      appearance.skin,
      appearance.skinHi,
      appearance.skinSh,
      appearance.shirt,
      appearance.shirtHi,
      appearance.shirtSh,
      appearance.accent,
      appearance.pants,
      appearance.glasses,
      appearance.headset
    ]
  );

  return (
    <img
      src={src}
      alt=""
      width={size}
      height={size}
      decoding="async"
      draggable={false}
      className={className}
      style={{
        boxSizing: "content-box",
        width: size,
        height: size,
        borderRadius: 5,
        border: "1px solid var(--rfs-line-strong)",
        display: "block",
        flexShrink: 0,
        imageRendering: "pixelated"
      }}
      aria-hidden="true"
    />
  );
});
