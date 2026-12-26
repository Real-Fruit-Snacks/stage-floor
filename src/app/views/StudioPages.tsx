/* The main area of the studio layout, with the page that is open. */

import { DiffsPage } from "./DiffsPage";
import { FloorPage } from "./FloorPage";
import { MemoryPage } from "./MemoryPage";
import { RoutingPage } from "./RoutingPage";
import { SchedulesPage } from "./SchedulesPage";
import { SettingsPage } from "./SettingsPage";
import { InboxPage, PreviewPage, TerminalPage, WallPage } from "./SmallPages";
import { TasksPage } from "./TasksPage";
import { ThreadPage } from "./ThreadPage";
import type { ViewProps } from "./types";

export function StudioPages({ studio, actions }: ViewProps) {
  const { page, stageMainRef } = studio.nav;

  return (
    <main ref={stageMainRef} className="stage-main rfs-scroll-region" data-page={page} data-focus-rest tabIndex={-1}>
      {page === "floor" && <FloorPage studio={studio} actions={actions} />}
      {page === "wall" && <WallPage studio={studio} actions={actions} />}
      {page === "preview" && <PreviewPage studio={studio} actions={actions} />}
      {page === "thread" && <ThreadPage studio={studio} actions={actions} />}
      {page === "pty" && <TerminalPage studio={studio} />}
      {page === "diffs" && <DiffsPage studio={studio} />}
      {page === "inbox" && <InboxPage studio={studio} actions={actions} />}
      {page === "routing" && <RoutingPage studio={studio} />}
      {page === "tasks" && <TasksPage studio={studio} actions={actions} />}
      {page === "memory" && <MemoryPage studio={studio} actions={actions} />}
      {page === "mcp" && <SchedulesPage studio={studio} actions={actions} />}
      {page === "settings" && <SettingsPage studio={studio} />}
    </main>
  );
}
