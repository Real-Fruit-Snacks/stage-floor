import { useCallback, useEffect, useRef, useState } from "react";
import {
  hiveCreateDvrSession,
  hiveGetDvrEvents,
  hiveListDvrSessions,
  hiveRecordDvrEvent
} from "../transport/hive-client.ts";
import type { DvrEvent, DvrSessionSummary } from "../transport/types.ts";
import { buildDemoDvrEvents, createSessionId, loadLocalDvrEvents, saveLocalDvrEvents } from "./dvr.ts";

const DEMO_SESSION = "dvr-sandbox";

/**
 * Records what happens on the floor and plays it back. The session being recorded and the
 * session being viewed are separate, so opening an old one never stops the recording.
 */
export function useSessionReplay(hiveOnline: boolean, hiveUrl: string | null) {
  const [liveId] = useState(createSessionId);
  const [viewedId, setViewedId] = useState<string | null>(null);
  const [sessions, setSessions] = useState<DvrSessionSummary[]>([]);
  const [liveEvents, setLiveEvents] = useState<DvrEvent[]>(() => {
    const saved = loadLocalDvrEvents();
    return saved.length > 0 ? saved : buildDemoDvrEvents(DEMO_SESSION);
  });
  const [viewedEvents, setViewedEvents] = useState<DvrEvent[]>([]);
  const [recording, setRecording] = useState(true);
  const recordingRef = useRef(recording);
  recordingRef.current = recording;
  const hiveOnlineRef = useRef(hiveOnline);
  hiveOnlineRef.current = hiveOnline;
  // Older Hive builds have no session routes.
  const hiveSupportedRef = useRef(false);
  const [open, setOpen] = useState(false);
  const [replayMode, setReplayMode] = useState(false);
  const [cursorTs, setCursorTs] = useState(() => Date.now());
  const request = useRef(0);

  const record = useCallback((partial: Omit<DvrEvent, "id" | "sessionId" | "ts"> & { ts?: number }) => {
    if (!recordingRef.current) return;
    const ev: DvrEvent = {
      id: `ev-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
      sessionId: liveId,
      ts: partial.ts ?? Date.now(),
      ...partial
    };
    setLiveEvents((prev) => {
      const next = [...prev.filter((e) => e.sessionId === liveId).slice(-499), ev];
      saveLocalDvrEvents(next);
      return next;
    });
    if (hiveOnlineRef.current && hiveSupportedRef.current) void hiveRecordDvrEvent(ev);
  }, [liveId]);

  /** Removes the sandbox's sample events, so they never mix with a live server's. */
  const dropDemoEvents = useCallback(() => {
    setLiveEvents((prev) => {
      const liveOnly = prev.filter((e) => e.sessionId !== DEMO_SESSION);
      if (liveOnly.length !== prev.length) saveLocalDvrEvents(liveOnly);
      return liveOnly;
    });
  }, []);

  /** Takes over what a Hive snapshot says about sessions. */
  const syncHiveSessions = useCallback((supported: boolean, list?: DvrSessionSummary[]) => {
    hiveSupportedRef.current = supported;
    if (Array.isArray(list)) setSessions(list);
  }, []);

  useEffect(() => {
    if (!hiveOnline || !hiveSupportedRef.current) return;
    void hiveCreateDvrSession({
      id: liveId,
      title: `Studio ${new Date().toISOString().slice(0, 16).replace("T", " ")}`,
      repo: "all"
    }).then(() => hiveListDvrSessions()).then((list) => {
      if (list) setSessions(list);
    });
  }, [hiveOnline, liveId]);

  const showLive = useCallback(() => {
    request.current++;
    setViewedId(null);
    setViewedEvents([]);
    setReplayMode(false);
  }, []);

  // A hidden replay must never override the visible live floor.
  useEffect(showLive, [showLive, hiveUrl, open]);

  /** Opens a saved session. Returns a message when it cannot. */
  const openSession = async (id: string): Promise<string | undefined> => {
    if (id === liveId) {
      showLive();
      return;
    }
    const current = ++request.current;
    if (!hiveOnline || !hiveUrl) return "[!] Connect Hive to open a saved session.";
    const list = await hiveGetDvrEvents(id, hiveUrl);
    if (current !== request.current) return;
    if (!Array.isArray(list) || !list.length) {
      return list ? "[i] No recorded events in this session." : "[!] The session could not be loaded.";
    }
    setViewedId(id);
    setViewedEvents(list);
    setCursorTs(list[0].ts);
    setReplayMode(true);
  };

  const changeReplayMode = (next: boolean) => {
    if (next) {
      setReplayMode(true);
      return;
    }
    showLive();
    setCursorTs(Date.now());
  };

  // The floor and other views that skip a redraw receive these.
  const toggleOpen = useCallback(() => setOpen((v) => !v), []);
  const toggleRecording = useCallback(() => setRecording((r) => !r), []);

  return {
    liveId,
    liveEvents,
    sessions,
    activeId: viewedId ?? liveId,
    events: viewedId ? viewedEvents : liveEvents,
    recording,
    open,
    replayMode,
    cursorTs,
    record,
    dropDemoEvents,
    syncHiveSessions,
    openSession,
    changeReplayMode,
    seek: setCursorTs,
    toggleOpen,
    toggleRecording
  };
}
