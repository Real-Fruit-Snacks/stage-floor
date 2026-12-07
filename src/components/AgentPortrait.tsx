import { useEffect, useRef } from "react";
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

export function AgentPortrait({ appearance, size = 28, isLight, className }: Props) {
  const ref = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const px = computePortraitBackingSize(size, window.devicePixelRatio || 1);
    if (c.width !== px || c.height !== px) {
      c.width = px;
      c.height = px;
    }
    drawTallCrewPortrait(c, appearance, isLight);
  }, [appearance, isLight, size]);

  return (
    <canvas
      ref={ref}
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
}
