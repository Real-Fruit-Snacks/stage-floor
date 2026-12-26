import { useRef, useState } from "react";

/**
 * Hands out one object for as long as the component lives. Its functions always run the latest version, so a view that
 * receives them is not drawn again because a handler was made anew.
 */
export function useStableActions<T extends { [Name in keyof T]: (...args: never[]) => unknown }>(latest: T): T {
  const current = useRef(latest);
  current.current = latest;
  const [stable] = useState(() => {
    const names = Object.keys(latest) as Array<keyof T>;
    return Object.fromEntries(names.map((name) => [name, (...args: never[]) => current.current[name](...args)])) as unknown as T;
  });
  return stable;
}
