/* What a menu or a question shows is what it acts on. This says whether that is still so. */

import type { BlackboardFact } from "../transport/types";
import type { Navigation } from "./navigation";
import type { RosterFilter } from "./roster-filter";
import type { Services } from "./services";
import type { StudioModel } from "./studio-model";
import type { ThreadData } from "./thread-data";
import type { TransportLink } from "./transport-link";
import type { Workspace } from "./workspace";

/** What a menu or a question can name or use. */
export interface StudioNow {
  model: StudioModel;
  workspace: Workspace;
  nav: Navigation;
  roster: RosterFilter;
  link: TransportLink;
  services: Services;
  threads: ThreadData;
}

/** Compares everything that a menu or a question names or uses with what is there now. */
export type Still = (now: StudioNow) => boolean;

/** Whether these fields say the same. A field that is missing, empty or off counts as the same. */
export function same<T extends object>(now: T | undefined, then: T | undefined, fields: ReadonlyArray<keyof T>): boolean {
  if (!now || !then) return !now && !then;
  return fields.every((field) => Object.is(now[field] || null, then[field] || null));
}

type Facts = Pick<Workspace, "facts" | "foundFacts">;

/** The facts as the page shows them. The list can be newer than what a search found. */
export function shownFacts({ facts, foundFacts }: Facts): BlackboardFact[] {
  if (!foundFacts) return facts;
  const listed = new Map(facts.map((fact) => [fact.id, fact]));
  return foundFacts.map((fact) => listed.get(fact.id) ?? fact);
}

export const shownFact = (workspace: Facts, id: string) => shownFacts(workspace).find((fact) => fact.id === id);
