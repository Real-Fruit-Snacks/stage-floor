/* The short message at the edge of the screen and the line in the bottom bar. */

import { createStore } from "./store";

export type Notices = ReturnType<typeof createNotices>;

const clock = () => new Date().toTimeString().slice(0, 5);

export function createNotices() {
  const toast = createStore<string | null>(null);
  const ticker = createStore({ time: clock(), text: "Sandbox ready" });
  let toastTimer: number | undefined;
  return {
    toast,
    ticker,
    showToast(msg: string): void {
      toast.set(msg);
      window.clearTimeout(toastTimer);
      toastTimer = window.setTimeout(() => toast.set(null), 2600);
    },
    pushTicker(text: string): void {
      ticker.set({ time: clock(), text });
    }
  };
}
