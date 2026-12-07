import { useEffect, useRef } from "react";
import type { AgentAppearance } from "../transport/types";
import { drawTallCrewPortrait, PORTRAIT_CROP } from "../engine/sprites-tall";

interface Props {
  appearance: AgentAppearance;
  size?: number;
  isLight: boolean;
  className?: string;
}

export function AgentPortrait({ appearance, size = 28, isLight, className }: Props) {
  const ref = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    // Backing size is an exact integer multiple of PORTRAIT_CROP.sw (14px) so headshots fill the frame with 100% uniform pixels
    const mult = Math.max(2, Math.ceil((size * dpr) / PORTRAIT_CROP.sw));
    const px = PORTRAIT_CROP.sw * mult;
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
