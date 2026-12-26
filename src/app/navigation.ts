/* Where the user is: layout, page, project floor and selected agent. */

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { StudioPageId } from "../engine/director-brain";

export type PageId = StudioPageId;
export type LayoutMode = "studio" | "split";
export type SplitTab = "chat" | "pty" | "family" | "diff" | "inbox";
export type Navigation = ReturnType<typeof useNavigation>;

export function useNavigation() {
  const [layout, setLayout] = useState<LayoutMode>("studio");
  const [page, setPage] = useState<PageId>("floor");
  const [activeRepo, setActiveRepo] = useState<string | "all">("all");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(
    () => typeof window !== "undefined" && window.innerWidth <= 960 && window.innerWidth > 720
  );
  const sidebarUserToggledRef = useRef(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [floorChatOpen, setFloorChatOpen] = useState(false);
  const [splitTab, setSplitTab] = useState<SplitTab>("chat");
  const [splitFontPx, setSplitFontPx] = useState(12);
  const stageMainRef = useRef<HTMLElement | null>(null);
  const splitBodyRef = useRef<HTMLDivElement | null>(null);
  // Mission control tiles that the user pinned
  const [wallPinnedIds, setWallPinnedIds] = useState<string[]>([]);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const drawerRef = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const drawer = drawerRef.current;
    if (!mobileDrawerOpen || !drawer) return;
    const opener = document.activeElement;
    drawer.showModal();
    return () => {
      drawer.close();
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true });
    };
  }, [mobileDrawerOpen]);

  // Reset scroll container to top when switching views/suites so pages never open pre-scrolled mid-body
  useEffect(() => {
    if (stageMainRef.current) {
      stageMainRef.current.scrollTop = 0;
    }
  }, [page, activeRepo, layout]);

  // Auto-collapse sidebar into icon rail on tablet widths (721..960px) unless manually toggled
  useEffect(() => {
    const onResize = () => {
      const w = window.innerWidth;
      if (w > 720) setMobileDrawerOpen(false);
      if (sidebarUserToggledRef.current) return;
      setSidebarCollapsed(w <= 960 && w > 720);
    };
    window.addEventListener("resize", onResize, { passive: true });
    return () => window.removeEventListener("resize", onResize);
  }, []);

  return {
    layout, setLayout,
    page, setPage,
    activeRepo, setActiveRepo,
    selectedId, setSelectedId,
    sidebarCollapsed, setSidebarCollapsed, sidebarUserToggledRef,
    mobileDrawerOpen, setMobileDrawerOpen, drawerRef,
    floorChatOpen, setFloorChatOpen,
    splitTab, setSplitTab,
    splitFontPx, setSplitFontPx,
    wallPinnedIds, setWallPinnedIds,
    stageMainRef, splitBodyRef
  };
}
