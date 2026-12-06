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
    if (ref.current) {
      drawTallCrewPortrait(ref.current, appearance, isLight);
    }
  }, [appearance, isLight, size]);

  return (
    <canvas
      ref={ref}
      width={size}
      height={size}
      className={className}
      style={{
        width: size,
        height: size,
        borderRadius: 4,
        border: "1px solid var(--rfs-line-strong)",
        imageRendering: "pixelated",
        display: "block",
        flexShrink: 0
      }}
      aria-hidden="true"
    />
  );
}
