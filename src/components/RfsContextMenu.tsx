import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { UiIcon, type UiIconName } from "./NavIcon";

export type ContextMenuItem =
  | { type: "separator" }
  | {
      type?: "item";
      id: string;
      label: string;
      hint?: string;
      icon?: UiIconName;
      checked?: boolean;
      danger?: boolean;
      disabled?: boolean;
      onSelect: () => void;
    };

export interface ContextMenuState {
  x: number;
  y: number;
  header?: string;
  items: ContextMenuItem[];
}

export function RfsContextMenu({
  menu,
  onClose
}: {
  menu: ContextMenuState | null;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const openedAtRef = useRef<number>(0);
  const [pos, setPos] = useState<{ left: number; top: number }>({ left: 0, top: 0 });
  const [activeIdx, setActiveIdx] = useState(-1);
  const [isMobileSheet, setIsMobileSheet] = useState(
    () => typeof window !== "undefined" && window.innerWidth <= 720
  );

  useEffect(() => {
    const sync = () => setIsMobileSheet(window.innerWidth <= 720);
    window.addEventListener("resize", sync);
    return () => window.removeEventListener("resize", sync);
  }, []);

  const actionable = (menu?.items ?? [])
    .map((item, idx) => ({ item, idx }))
    .filter((x): x is { item: Extract<ContextMenuItem, { id: string }>; idx: number } => x.item.type !== "separator" && !x.item.disabled);

  useLayoutEffect(() => {
    if (!menu) return;
    openedAtRef.current = Date.now();
    setActiveIdx(-1);
    const el = ref.current;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const pad = 8;
    const w = el?.offsetWidth || 228;
    const h = el?.offsetHeight || Math.min(340, menu.items.length * 32 + 32);
    const left = Math.max(pad, Math.min(vw - w - pad, menu.x));
    const top = Math.max(pad, Math.min(vh - h - pad, menu.y));
    setPos({ left: Math.round(left), top: Math.round(top) });
  }, [menu]);

  // Once, when the menu opens. An update that arrives later leaves the focus on the item it has reached.
  useEffect(() => {
    if (menu) ref.current?.focus();
  }, [menu]);

  useEffect(() => {
    if (!menu) return;
    const moveTo = (idx: number) => {
      setActiveIdx(idx);
      ref.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")[idx]?.focus();
    };

    const onPointerDown = (e: PointerEvent) => {
      // On mobile bottom sheets, let .rfs-ctx-backdrop's onClick handle dismissal post-touchend
      // so the backdrop stays mounted through finger-up and never leaks tap-through clicks.
      if (isMobileSheet) return;
      const target = e.target as Node | null;
      if (target && ref.current?.contains(target)) return;
      onClose();
    };
    const onScroll = (e: Event) => {
      const target = e.target as Node | null;
      // Never dismiss when scrolling inside the overflowing menu/bottom-sheet itself
      if (target && ref.current?.contains(target)) return;
      onClose();
    };
    const onResize = () => {
      if (!isMobileSheet) onClose();
    };
    const onBlur = () => onClose();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
        return;
      }
      if (!actionable.length) return;
      if (e.key === "ArrowDown") {
        e.preventDefault();
        moveTo((activeIdx + 1) % actionable.length);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        moveTo(activeIdx <= 0 ? actionable.length - 1 : activeIdx - 1);
      } else if (e.key === "Enter" || e.key === " ") {
        if (activeIdx >= 0 && actionable[activeIdx]) {
          e.preventDefault();
          actionable[activeIdx].item.onSelect();
          onClose();
        }
      }
    };

    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onResize);
    window.addEventListener("blur", onBlur);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("blur", onBlur);
    };
  }, [menu, activeIdx, actionable, isMobileSheet, onClose]);

  if (!menu) return null;

  return (
    <div role="region" aria-label="Available actions">
      {isMobileSheet && (
        <div
          className="rfs-ctx-backdrop"
          aria-hidden="true"
          onPointerDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
          }}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            if (Date.now() - openedAtRef.current < 320) return;
            onClose();
          }}
        />
      )}
      <div
        ref={ref}
        tabIndex={-1}
        role="menu"
        aria-label={menu.header ?? "Context menu"}
        className={`rfs-ctx-menu ${isMobileSheet ? "is-mobile-sheet" : ""}`}
        style={isMobileSheet ? undefined : { left: `${pos.left}px`, top: `${pos.top}px` }}
        onContextMenu={(e) => e.preventDefault()}
      >
        {menu.header && <div className="rfs-ctx-head">{menu.header}</div>}
        {menu.items.map((item, idx) => {
          if (item.type === "separator") {
            return <div key={`sep-${idx}`} role="separator" className="rfs-ctx-sep" />;
          }
          const actPos = actionable.findIndex((a) => a.idx === idx);
          const isActive = actPos >= 0 && actPos === activeIdx;
          return (
            <button
              key={item.id}
              type="button"
              role="menuitem"
              disabled={item.disabled}
              className={`rfs-ctx-item ${isActive ? "is-active" : ""} ${item.danger ? "is-danger" : ""}`}
              onMouseEnter={() => {
                if (actPos >= 0) setActiveIdx(actPos);
              }}
              onFocus={() => setActiveIdx(actPos)}
              onClick={() => {
                if (item.disabled) return;
                item.onSelect();
                onClose();
              }}
            >
              <span className="rfs-ctx-item-left">
                {item.checked ? (
                  <svg viewBox="0 0 12 12" width="11" height="11" aria-hidden="true" className="rfs-ctx-check">
                    <path
                      d="M2.25 6.25L4.75 8.75L9.75 3.25"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.75"
                      strokeLinecap="square"
                      strokeLinejoin="miter"
                    />
                  </svg>
                ) : item.icon ? (
                  <UiIcon name={item.icon} size={12} />
                ) : (
                  <span className="rfs-ctx-spacer" aria-hidden="true" />
                )}
                <span>{item.label}</span>
              </span>
              {item.hint && <span className="rfs-ctx-hint">{item.hint}</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}
