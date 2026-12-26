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

/** Waits until what was asked for is drawn. */
export const turns = page => page.evaluate(async () => {
  await document.fonts.ready;
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  await Promise.all(document.getAnimations().filter(a => a.effect?.getTiming().iterations === 1)
    .map(a => a.finished.catch(() => {})));
});

export const activate = (page, selector) => page.locator(selector).first().evaluate(el => el.click());
