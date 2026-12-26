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

/** Fails when this takes longer. What is late goes on, so close what it works with. */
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

/** Waits until what was asked for is drawn. */
export const turns = page => page.evaluate(async () => {
  await document.fonts.ready;
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  await Promise.all(document.getAnimations().filter(a => a.effect?.getTiming().iterations === 1)
    .map(a => a.finished.catch(() => {})));
});

export const activate = (page, selector) => page.locator(selector).first().evaluate(el => el.click());
