import { useRef } from "react";

/**
 * Keeps the earlier value for as long as the new one says the same. Lists are worked out again after every message from
 * the server, and most of the time nothing in them has changed. A view that gets the earlier list is not drawn again.
 */
export function useSame<T>(next: T, same: (before: T, after: T) => boolean): T {
  const kept = useRef(next);
  if (!same(kept.current, next)) kept.current = next;
  return kept.current;
}

export function sameItems<T>(before: readonly T[], after: readonly T[]): boolean {
  return before.length === after.length && before.every((item, i) => Object.is(item, after[i]));
}

/** For lists whose items are made anew each time, such as the agents of a room with a layout of its own or in a replay. */
export function sameContents<T extends object>(before: readonly T[], after: readonly T[]): boolean {
  return before.length === after.length && before.every((item, i) => sameFields(item, after[i]));
}

/** Compares every field there is, so none can be forgotten. */
export function sameFields<T extends object>(before: T | undefined, after: T | undefined): boolean {
  if (Object.is(before, after)) return true;
  if (!before || !after) return false;
  const keys = Object.keys(before) as Array<keyof T>;
  return keys.length === Object.keys(after).length && keys.every((key) => Object.hasOwn(after, key) && Object.is(before[key], after[key]));
}
