import { memo } from "react";
import type { StudioPageId } from "../engine/director-brain";

/**
 * RFS Precision Silkscreen 24x24 navigation icons (1.75px square/miter strokes).
 * Zero emoji, zero external icon fonts, crisp at 16px across LX 263 Dark & LX 512 Light.
 */
export const NavIcon = memo(function NavIcon({ page, size = 16 }: { page: StudioPageId; size?: number }) {
  const common = {
    width: size,
    height: size,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.75,
    strokeLinecap: "square" as const,
    strokeLinejoin: "miter" as const,
    "aria-hidden": true as const,
    className: "rfs-nav-ico"
  };

  switch (page) {
    case "floor":
      // Studio 2D architectural floorplan
      return (
        <svg {...common}>
          <rect x="3" y="3" width="18" height="18" />
          <path d="M10 3v8M3 11h11M17 11h4M15 11v10" />
        </svg>
      );
    case "wall":
      // Mission Control 2x2 live multi-agent wall
      return (
        <svg {...common}>
          <rect x="3" y="3" width="7.5" height="7.5" />
          <rect x="13.5" y="3" width="7.5" height="7.5" />
          <rect x="3" y="13.5" width="7.5" height="7.5" />
          <rect x="13.5" y="13.5" width="7.5" height="7.5" />
        </svg>
      );
    case "preview":
      // Live App Preview viewport frame
      return (
        <svg {...common}>
          <rect x="3" y="4" width="18" height="16" />
          <path d="M3 8.5h18M7 6.2h.01M10 6.2h.01" />
          <path d="M9.5 14l2 2 4-4" />
        </svg>
      );
    case "thread":
      // Thread timeline nodes & turn stream
      return (
        <svg {...common}>
          <path d="M4 5h16v9H9l-5 4V5z" />
          <path d="M8 9h8M8 12h5" />
        </svg>
      );
    case "pty":
      // Terminal deck shell prompt
      return (
        <svg {...common}>
          <rect x="3" y="4" width="18" height="16" />
          <path d="M7 9l3 3-3 3M13 15h4" />
        </svg>
      );
    case "diffs":
      // Git & Diffs (+/- patch comparison)
      return (
        <svg {...common}>
          <rect x="3" y="4" width="18" height="16" />
          <path d="M12 4v16M6.5 9.5h3M8 8v3M14.5 14.5h3" />
        </svg>
      );
    case "inbox":
      // Approval Inbox gate shield
      return (
        <svg {...common}>
          <path d="M12 3l8 3v6c0 4.5-3.4 7.7-8 9-4.6-1.3-8-4.5-8-9V6l8-3z" />
          <path d="M9 12l2 2 4-4" />
        </svg>
      );
    case "routing":
      // Director Routing DMX console faders
      return (
        <svg {...common}>
          <path d="M5 4v16M12 4v16M19 4v16" />
          <rect x="3" y="7" width="4" height="3" fill="var(--rfs-rail)" />
          <rect x="10" y="14" width="4" height="3" fill="var(--rfs-rail)" />
          <rect x="17" y="9" width="4" height="3" fill="var(--rfs-rail)" />
        </svg>
      );
    case "tasks":
      // Tasks Kanban 3-column board
      return (
        <svg {...common}>
          <rect x="3" y="4" width="18" height="16" />
          <path d="M9 4v16M15 4v16M6 8v6M12 8v9M18 8v4" />
        </svg>
      );
    case "memory":
      // Hive Memory SQLite blackboard stack
      return (
        <svg {...common}>
          <ellipse cx="12" cy="6" rx="8" ry="2.5" />
          <path d="M4 6v12c0 1.4 3.6 2.5 8 2.5s8-1.1 8-2.5V6" />
          <path d="M4 12c0 1.4 3.6 2.5 8 2.5s8-1.1 8-2.5" />
        </svg>
      );
    case "mcp":
      // MCP & Cron scheduled clock/node
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="8.5" />
          <path d="M12 7.5V12l3.5 2" />
        </svg>
      );
    case "settings":
      return (
        <svg {...common}>
          <use href="./rfs-icons.svg#rfs-i-settings" />
        </svg>
      );
  }
});

type StudioGlyph = "search" | "sun" | "moon" | "server" | "menu" | "settings" | "plus" |
  "pin" | "archive" | "close" | "chevron-down" | "arrow-right" | "git-branch" | "play" | "pause" |
  "edit" | "trash" | "check" | "sliders" | "bell" | "wifi" | "shield-check" |
  "alert-triangle" | "terminal" | "filter" | "check-circle" | "folder";

export const Glyph = memo(function Glyph({ name, size = 18 }: { name: StudioGlyph; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className="studio-glyph" aria-hidden="true">
      <use href={`./rfs-icons.svg#rfs-i-${name}`} />
    </svg>
  );
});

export type UiIconName = "arrow-left" | "arrow-right" | "chevron-left" | "chevron-right" | "close" | "plus";

/**
 * RFS Precision Silkscreen 24x24 UI action icons (1.75px square/miter strokes).
 * Replaces raw ASCII arrows (`<-`, `->`, `<`, `>`, `x`) with sharp vector geometry.
 */
export const UiIcon = memo(function UiIcon({ name, size = 13 }: { name: UiIconName; size?: number }) {
  const common = {
    width: size,
    height: size,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.75,
    strokeLinecap: "square" as const,
    strokeLinejoin: "miter" as const,
    "aria-hidden": true as const,
    style: { display: "block", flexShrink: 0 }
  };

  switch (name) {
    case "arrow-left":
      return (
        <svg {...common}>
          <path d="M19 12H6M11 6l-6 6 6 6" />
        </svg>
      );
    case "arrow-right":
      return (
        <svg {...common}>
          <path d="M5 12h13M13 6l6 6-6 6" />
        </svg>
      );
    case "chevron-left":
      return (
        <svg {...common}>
          <path d="M15 6l-6 6 6 6" />
        </svg>
      );
    case "chevron-right":
      return (
        <svg {...common}>
          <path d="M9 6l6 6-6 6" />
        </svg>
      );
    case "close":
      return (
        <svg {...common}>
          <path d="M6 6l12 12M18 6L6 18" />
        </svg>
      );
    case "plus":
      return (
        <svg {...common}>
          <path d="M12 5v14M5 12h14" />
        </svg>
      );
  }
});
