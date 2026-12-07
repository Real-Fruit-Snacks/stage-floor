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
  const [pos, setPos] = useState<{ left: number; top: number }>({ left: 0, top: 0 });
  const [activeIdx, setActiveIdx] = useState(-1);

  const actionable = (menu?.items ?? [])
    .map((item, idx) => ({ item, idx }))
    .filter((x): x is { item: Extract<ContextMenuItem, { id: string }>; idx: number } => x.item.type !== "separator" && !x.item.disabled);

  useLayoutEffect(() => {
    if (!menu) return;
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

  useEffect(() => {
    if (!menu) return;
    ref.current?.focus();

    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (target && ref.current?.contains(target)) return;
      onClose();
    };
    const onScroll = () => onClose();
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
        setActiveIdx((i) => (i + 1) % actionable.length);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setActiveIdx((i) => (i <= 0 ? actionable.length - 1 : i - 1));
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
    window.addEventListener("resize", onScroll);
    window.addEventListener("blur", onBlur);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onScroll);
      window.removeEventListener("blur", onBlur);
    };
  }, [menu, activeIdx, actionable, onClose]);

  if (!menu) return null;
  const isMobileSheet = typeof window !== "undefined" && window.innerWidth <= 640;

  return (
    <>
      {isMobileSheet && (
        <div
          className="rfs-ctx-backdrop"
          aria-hidden="true"
          onClick={onClose}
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
    </>
  );
}
