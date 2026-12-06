import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { PermissionMode } from "../transport/types";

export interface RfsSelectOption<T extends string = string> {
  value: T;
  label: string;
  hint?: string;
}

export const PERMISSION_MODE_OPTIONS: ReadonlyArray<RfsSelectOption<PermissionMode>> = [
  {
    value: "full-access",
    label: "[auto] hands-off",
    hint: "Autonomous in worktree · escalates only if blocked"
  },
  {
    value: "supervised",
    label: "[sup] supervised",
    hint: "Edits run free · asks on shell & risky commands"
  },
  {
    value: "approval-required",
    label: "[gate] strict gate",
    hint: "Pauses every tool/command for Approval Inbox"
  }
];

export interface RfsSelectProps<T extends string = string> {
  value: T;
  options: ReadonlyArray<RfsSelectOption<T>>;
  onChange: (value: T) => void;
  ariaLabel?: string;
  id?: string;
  className?: string;
  style?: React.CSSProperties;
  compact?: boolean;
  align?: "start" | "end";
}

interface MenuCoords {
  top: number;
  left: number;
  minWidth: number;
  maxWidth: number;
  maxHeight: number;
  placement: "bottom" | "top";
}

export function RfsSelect<T extends string = string>({
  value,
  options,
  onChange,
  ariaLabel,
  id,
  className,
  style,
  compact = false,
  align = "start"
}: RfsSelectProps<T>) {
  const autoId = useId();
  const triggerId = id ?? `rfs-sel-${autoId}`;
  const listboxId = `${triggerId}-list`;

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const [open, setOpen] = useState(false);
  const [activeIdx, setActiveIdx] = useState(0);
  const [coords, setCoords] = useState<MenuCoords | null>(null);

  const selectedIdx = Math.max(
    0,
    options.findIndex((o) => o.value === value)
  );
  const selectedOpt = options[selectedIdx] ?? options[0];
  const hasHints = options.some((o) => Boolean(o.hint));

  const reposition = useCallback(() => {
    const trig = triggerRef.current;
    if (!trig) return;
    const rect = trig.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const pad = 8;

    const preferredMin = Math.max(rect.width, hasHints ? 248 : 156);
    const maxWidth = Math.min(340, Math.max(140, vw - pad * 2));
    const minWidth = Math.min(preferredMin, maxWidth);
    const measuredW = menuRef.current?.offsetWidth ?? minWidth;
    const width = Math.min(maxWidth, Math.max(minWidth, measuredW));

    const maxHeight = Math.min(280, Math.max(120, Math.floor(vh * 0.46)));
    const estimatedH = Math.min(
      maxHeight,
      menuRef.current?.scrollHeight || options.length * (hasHints ? 48 : 34) + 10
    );

    const spaceBelow = vh - rect.bottom - pad;
    const spaceAbove = rect.top - pad;
    const flipTop = spaceBelow < estimatedH && spaceAbove > spaceBelow;

    const top = flipTop
      ? Math.max(pad, rect.top - estimatedH - 4)
      : Math.min(vh - estimatedH - pad, rect.bottom + 4);

    const rawLeft = align === "end" ? rect.right - width : rect.left;
    const left = Math.max(pad, Math.min(vw - width - pad, rawLeft));

    setCoords({
      top: Math.round(top),
      left: Math.round(left),
      minWidth: Math.round(minWidth),
      maxWidth: Math.round(maxWidth),
      maxHeight: Math.round(maxHeight),
      placement: flipTop ? "top" : "bottom"
    });
  }, [align, hasHints, options.length]);

  const openMenu = useCallback(() => {
    setActiveIdx(selectedIdx);
    setOpen(true);
  }, [selectedIdx]);

  const closeMenu = useCallback((refocus = false) => {
    setOpen(false);
    if (refocus) {
      window.requestAnimationFrame(() => triggerRef.current?.focus());
    }
  }, []);

  // Promote listbox into Top Layer via Popover API when supported (escapes <dialog> & overflow:hidden)
  useLayoutEffect(() => {
    const el = menuRef.current as (HTMLDivElement & { showPopover?: () => void; hidePopover?: () => void }) | null;
    if (!el) return;
    if (open) {
      try {
        if (typeof el.showPopover === "function" && !el.matches(":popover-open")) {
          el.showPopover();
        }
      } catch {
        /* fallback to fixed z-index */
      }
      reposition();
    } else {
      try {
        if (typeof el.hidePopover === "function" && el.matches(":popover-open")) {
          el.hidePopover();
        }
      } catch {
        /* ignore */
      }
    }
  }, [open, reposition]);

  useEffect(() => {
    if (!open) return;

    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      closeMenu(false);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        closeMenu(true);
        return;
      }
      if (e.key === "Tab") {
        closeMenu(false);
        return;
      }
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setActiveIdx((i) => (i + 1) % Math.max(1, options.length));
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setActiveIdx((i) => (i - 1 + options.length) % Math.max(1, options.length));
        return;
      }
      if (e.key === "Home") {
        e.preventDefault();
        setActiveIdx(0);
        return;
      }
      if (e.key === "End") {
        e.preventDefault();
        setActiveIdx(Math.max(0, options.length - 1));
        return;
      }
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        e.stopPropagation();
        const chosen = options[activeIdx];
        if (chosen) onChange(chosen.value);
        closeMenu(true);
      }
    };

    const onViewportChange = () => reposition();

    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("resize", onViewportChange);
    window.addEventListener("scroll", onViewportChange, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("resize", onViewportChange);
      window.removeEventListener("scroll", onViewportChange, true);
    };
  }, [open, activeIdx, options, onChange, closeMenu, reposition]);

  // Keep active option scrolled into view
  useEffect(() => {
    if (!open || !menuRef.current) return;
    const item = menuRef.current.querySelector<HTMLElement>(`[data-opt-idx="${activeIdx}"]`);
    item?.scrollIntoView({ block: "nearest" });
  }, [open, activeIdx]);

  const handleTriggerKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (open) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      openMenu();
    }
  };

  return (
    <span className={`rfs-select-wrap ${className ?? ""}`} style={style}>
      <button
        ref={triggerRef}
        id={triggerId}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listboxId}
        aria-activedescendant={open ? `${listboxId}-opt-${activeIdx}` : undefined}
        aria-label={ariaLabel}
        className={`rfs-select-trigger ${compact ? "is-compact" : ""} ${open ? "is-open" : ""}`}
        onClick={() => (open ? closeMenu(false) : openMenu())}
        onKeyDown={handleTriggerKeyDown}
      >
        <span className="rfs-select-label">{selectedOpt?.label ?? value}</span>
        <svg className="rfs-select-chev" viewBox="0 0 12 12" width="11" height="11" aria-hidden="true">
          <path
            d="M2.25 4.25L6 8L9.75 4.25"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="square"
            strokeLinejoin="miter"
          />
        </svg>
      </button>

      <div
        ref={menuRef}
        id={listboxId}
        role="listbox"
        aria-label={ariaLabel ?? "Options"}
        popover="manual"
        data-open={open ? "true" : "false"}
        data-placement={coords?.placement ?? "bottom"}
        className={`rfs-select-menu ${open ? "is-open" : ""}`}
        onClick={(e) => e.stopPropagation()}
        style={
          coords
            ? {
                top: `${coords.top}px`,
                left: `${coords.left}px`,
                minWidth: `${coords.minWidth}px`,
                maxWidth: `${coords.maxWidth}px`,
                maxHeight: `${coords.maxHeight}px`
              }
            : undefined
        }
      >
        {options.map((opt, idx) => {
          const isSelected = opt.value === value;
          const isActive = idx === activeIdx;
          return (
            <button
              key={opt.value}
              id={`${listboxId}-opt-${idx}`}
              type="button"
              role="option"
              data-opt-idx={idx}
              aria-selected={isSelected}
              tabIndex={-1}
              className={`rfs-select-opt ${isSelected ? "is-selected" : ""} ${isActive ? "is-active" : ""}`}
              onMouseEnter={() => setActiveIdx(idx)}
              onClick={() => {
                onChange(opt.value);
                closeMenu(true);
              }}
            >
              <span className="rfs-select-opt-main">
                <span className="rfs-select-opt-label">{opt.label}</span>
                {opt.hint && <span className="rfs-select-opt-hint">{opt.hint}</span>}
              </span>
              <span className="rfs-select-opt-mark" aria-hidden="true">
                {isSelected && (
                  <svg viewBox="0 0 12 12" width="11" height="11">
                    <path
                      d="M2.25 6.25L4.75 8.75L9.75 3.25"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.75"
                      strokeLinecap="square"
                      strokeLinejoin="miter"
                    />
                  </svg>
                )}
              </span>
            </button>
          );
        })}
      </div>
    </span>
  );
}
