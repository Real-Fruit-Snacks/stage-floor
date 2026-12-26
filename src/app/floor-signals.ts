/* The handle to the drawn room, and the short glow on an agent's desk when something happens there. */

import { useCallback, useRef, useState } from "react";
import type { AgentTelemetrySignal, StudioFloorHandle } from "../components/StudioFloorCanvas";

export type FloorSignals = ReturnType<typeof useFloorSignals>;

export function useFloorSignals() {
  const floorRef = useRef<StudioFloorHandle | null>(null);
  const [agentTelemetry, setAgentTelemetry] = useState<Record<string, AgentTelemetrySignal>>({});

  const pulseAgentTelemetry = useCallback(
    (agentId: string, kind: AgentTelemetrySignal["kind"], tickerText?: string, tickerTone?: "ok" | "warn" | "fail" | "steel" | "beacon") => {
      setAgentTelemetry((prev) => ({
        ...prev,
        [agentId]: { kind, updatedAt: Date.now() }
      }));
      if (tickerText) {
        floorRef.current?.spawnTicker(agentId, tickerText, tickerTone ?? "steel");
      }
    },
    []
  );

  return { floorRef, agentTelemetry, pulseAgentTelemetry };
}
