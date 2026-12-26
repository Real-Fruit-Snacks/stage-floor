import { useLayoutEffect, useState } from "react";

/** A value kept outside React state, so that a change draws only the components that read it. */
export interface Store<T> {
  get: () => T;
  set: (next: T) => void;
  subscribe: (listener: () => void) => () => void;
}

export function createStore<T>(initial: T): Store<T> {
  let value = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set(next) {
      if (Object.is(next, value)) return;
      value = next;
      for (const listener of [...listeners]) listener();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    }
  };
}

/**
 * Reads a store and draws the component again when it changes. The value goes through React state, so a change is drawn
 * together with the other state set in the same event, not ahead of it.
 */
export function useStore<T>(store: Store<T>): T {
  const [value, setValue] = useState(store.get);
  useLayoutEffect(() => {
    const read = () => setValue(store.get);
    read();
    return store.subscribe(read);
  }, [store]);
  return value;
}
