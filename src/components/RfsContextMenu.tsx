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
      /** One of several items of which exactly one is checked. */
      choice?: boolean;
      danger?: boolean;
      disabled?: boolean;
      onSelect: () => void;
    };

export interface ContextMenuState {
  x: number;
  y: number;
  header?: string;
  /** What the items act on and name. The menu closes when one of these is gone or no longer the same. */
  target?: {
    agentId?: string;
    /** The agent that gets what an item puts into the composer. */
    recipientId?: string;
    floor?: { suiteKey: string; label: string };
    task?: { id: string; agentId?: string; archived?: boolean };
    factId?: string;
  };
  items: ContextMenuItem[];
}

/** Gives the focus back to what had it, unless it is gone or something else took the focus. */
function returnFocus(opener: Element | null) {
  if (document.activeElement !== document.body || !(opener instanceof HTMLElement) || !opener.isConnected) return;
  opener.focus({ preventScroll: true });
  // The key that ran the item may still be down, and it must not run the opener as well.
  const release = () => {
    document.removeEventListener("keydown", onKeyDown, true);
    document.removeEventListener("keyup", release, true);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.repeat) e.preventDefault();
    else release();
  };
  document.addEventListener("keydown", onKeyDown, true);
  document.addEventListener("keyup", release, true);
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
  const [isMobileSheet, setIsMobileSheet] = useState(
    () => typeof window !== "undefined" && window.innerWidth <= 720
  );

  useEffect(() => {
    const sync = () => setIsMobileSheet(window.innerWidth <= 720);
    window.addEventListener("resize", sync);
    return () => window.removeEventListener("resize", sync);
  }, []);

  useLayoutEffect(() => {
    if (!menu) return;
    openedAtRef.current = Date.now();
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
    if (!menu) return;
    const opener = document.activeElement;
    ref.current?.focus();
    return () => returnFocus(opener);
  }, [menu]);

  useEffect(() => {
    if (!menu) return;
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
      if (e.ctrlKey || e.altKey || e.metaKey) return;
      // Only the focus says which item is active, so the browser runs exactly that one on Enter or Space.
      const step = e.key === "ArrowDown" || (e.key === "Tab" && !e.shiftKey) ? 1 : e.key === "ArrowUp" || e.key === "Tab" ? -1 : 0;
      if (!step) return;
      e.preventDefault();
      const items = [...(ref.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? [])];
      const at = items.indexOf(document.activeElement as HTMLButtonElement);
      items.at(at < 0 && step < 0 ? -1 : (at + step) % items.length)?.focus();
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
  }, [menu, isMobileSheet, onClose]);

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
          return (
            <button
              key={item.id}
              type="button"
              role={item.choice ? "menuitemradio" : "menuitem"}
              aria-checked={item.choice ? Boolean(item.checked) : undefined}
              disabled={item.disabled}
              className={`rfs-ctx-item ${item.danger ? "is-danger" : ""}`}
              onMouseMove={(e) => {
                // A list that scrolls under a resting mouse must not take the focus from the keyboard.
                if (e.movementX || e.movementY) e.currentTarget.focus({ preventScroll: true });
              }}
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
