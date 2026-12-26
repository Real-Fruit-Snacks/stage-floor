/* What a menu or a question shows is what it acts on. This tells whether that is still so. */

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

/**
 * Everything that a menu or a question names or uses, as it is now. This is read when it opens and again after every
 * change, so both times from the same lists.
 */
export type Uses = (now: StudioNow) => unknown[];

/** These fields of something, and whether it is there at all. */
export const fieldsOf = <T extends object>(item: T | undefined, ...fields: Array<keyof T>): unknown[] =>
  [Boolean(item), ...fields.map((field) => item?.[field])];

/** Whether nothing of it has changed. What is missing, empty or off counts as the same. */
export const unchanged = (now: unknown[], before: unknown[]): boolean =>
  now.length === before.length && now.every((value, i) => Object.is(value || null, before[i] || null));

type Facts = Pick<Workspace, "facts" | "foundFacts" | "factVersions">;

/** The one that Hive changed last. When Hive does not say, that is the known one. */
export const newerFact = (known: BlackboardFact | undefined, fact: BlackboardFact) =>
  known && (known.updatedAt ?? 0) >= (fact.updatedAt ?? 0) ? known : fact;

/** The facts as the page shows them. What a search found can be older than what the list says, or has said. */
export function shownFacts({ facts, foundFacts, factVersions }: Facts): BlackboardFact[] {
  if (!foundFacts) return facts;
  const listed = new Map(facts.map((fact) => [fact.id, fact]));
  return foundFacts.map((fact) => newerFact(factVersions.get(fact.id) ?? listed.get(fact.id), fact));
}

export const shownFact = (workspace: Facts, id: string) => shownFacts(workspace).find((fact) => fact.id === id);
