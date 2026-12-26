/* The connection in use, its status, and which connection owns an agent when several servers are mounted. */

import { useCallback, useRef, useState } from "react";
import type { ConnectionStatus, StageTransport, ThreadSearchHit } from "../transport/types";
import { FleetManager } from "../transport/fleet-manager";
import { MockTransport } from "../transport/mock-adapter";

export type TransportLink = ReturnType<typeof useTransportLink>;

export function useTransportLink() {
  const [connStatus, setConnStatus] = useState<ConnectionStatus>("demo");
  const [connDetail, setConnDetail] = useState("Local Studio Sandbox");
  const [activeProfile, setActiveProfile] = useState("demo");
  const [lastServerUrl, setLastServerUrl] = useState("ws://127.0.0.1:3773/ws");
  const connStatusRef = useRef(connStatus);
  connStatusRef.current = connStatus;

  const fleetRef = useRef<FleetManager | null>(null);
  if (!fleetRef.current) fleetRef.current = new FleetManager();
  const transportRef = useRef<StageTransport>(new MockTransport());
  const transportUnsubRef = useRef<(() => void) | null>(null);
  const userSwitchedTransportRef = useRef(false);

  const handleSearchServerThreads = useCallback((query: string): Promise<ThreadSearchHit[]> => {
    return transportRef.current.searchThreads ? transportRef.current.searchThreads(query, 20) : Promise.resolve([]);
  }, []);

  // Resolve the owning StageTransport for an agent or gate (primary vs mounted Multi-Host Fleet Mesh)
  const getTransportForAgent = useCallback((agentId: string): StageTransport => {
    const meshHit = fleetRef.current?.resolveTransportForAgent(agentId);
    return meshHit ? meshHit.transport : transportRef.current;
  }, []);

  const getTransportForGate = useCallback((gateId: string): StageTransport => {
    const meshHit = fleetRef.current?.resolveTransportForGate(gateId);
    return meshHit ? meshHit.transport : transportRef.current;
  }, []);

  return {
    connStatus, setConnStatus, connStatusRef,
    connDetail, setConnDetail,
    activeProfile, setActiveProfile,
    lastServerUrl, setLastServerUrl,
    fleetRef, transportRef, transportUnsubRef, userSwitchedTransportRef,
    getTransportForAgent, getTransportForGate, handleSearchServerThreads
  };
}
