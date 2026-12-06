import { useEffect, useRef } from "react";
import type { AgentAppearance } from "../transport/types";
import { drawTallCrewPortrait } from "../engine/sprites-tall";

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
    const px = Math.max(16, Math.round(size * dpr));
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
        borderRadius: 4,
        border: "1px solid var(--rfs-line-strong)",
        display: "block",
        flexShrink: 0
      }}
      aria-hidden="true"
    />
  );
}
