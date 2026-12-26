// What the browser checks share.
import { resolve, sep } from "node:path";

export const origin = "https://studio.test";
export const folder = (name) => resolve(import.meta.dirname, "..", name);

/** The file for an address of the page, or nothing when the page asks for something else. */
export function fileFor(address, base) {
  const url = new URL(address);
  const file = resolve(base, "." + decodeURIComponent(url.pathname));
  return url.origin === origin && file.startsWith(base + sep) ? file : undefined;
}

/** Fails when this takes longer. What is late goes on. */
export async function within(seconds, what, work) {
  let timer;
  const late = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${what} took more than ${seconds} seconds`)), seconds * 1000);
  });
  try {
    return await Promise.race([work, late]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Runs checks, some of them side by side. A check hands `keep` a function that closes what it has opened, and all of that
 * is closed when the check is over or late. What a late check still opens after that is closed at once.
 */
export async function runChecks(checks, { workers = 1, seconds = 120 } = {}) {
  const waiting = [...checks];
  const run = async check => {
    const closers = [];
    let over = false;
    const keep = async close => {
      if (over) await close();
      else closers.push(close);
    };
    try {
      await within(seconds, "A check", check(keep));
    } finally {
      over = true;
      const closed = await within(10, "Closing", Promise.allSettled(closers.map(close => close()))).catch(error => [{ reason: error }]);
      for (const { reason } of closed) if (reason) console.error(reason.message);
    }
  };
  const results = await Promise.allSettled(Array.from({ length: workers }, async () => {
    for (let check = waiting.shift(); check; check = waiting.shift()) await run(check);
  }));
  const failed = results.flatMap(({ reason }) => reason ?? []);
  if (failed.length) throw failed.length === 1 ? failed[0] : new AggregateError(failed, failed.length + " checks failed");
}

/** Waits until what was asked for is drawn. */
export const turns = page => page.evaluate(async () => {
  await document.fonts.ready;
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  await Promise.all(document.getAnimations().filter(a => a.effect?.getTiming().iterations === 1)
    .map(a => a.finished.catch(() => {})));
});

export const activate = (page, selector) => page.locator(selector).first().evaluate(el => el.click());
