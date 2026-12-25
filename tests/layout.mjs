// Run after pnpm build. Each viewport gets an isolated, offline sandbox.
import assert from "node:assert/strict";
import { resolve, sep } from "node:path";
import { chromium } from "playwright-core";

const origin = "https://studio.test";
const browser = await chromium.launch();
const turns = page => page.evaluate(async () => {
  await document.fonts.ready;
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  await Promise.all(document.getAnimations().filter(a => a.effect?.getTiming().iterations === 1)
    .map(a => a.finished.catch(() => {})));
});

async function snapshot(page, selectors) {
  await turns(page);
  return page.evaluate(list => list.map(selector => {
    const element = document.querySelector(selector);
    if (!element?.getClientRects().length) throw new Error("Missing element " + selector);
    const { x, y, width, height } = element.getBoundingClientRect();
    // Weight changes can alter text widths on another platform even when local rounding agrees.
    return [x, y + (element.closest("#page-scroll")?.scrollTop || 0), width, height,
      Number(getComputedStyle(element).fontWeight)];
  }), selectors);
}

async function stable(page, selectors) {
  const before = await snapshot(page, selectors);
  return async label => {
    const after = await snapshot(page, selectors);
    before.forEach((rect, index) => {
      assert(rect.every((value, i) => Math.abs(value - after[index][i]) < 1),
        label + " shifted " + selectors[index] + " from " + rect + " to " + after[index]);
    });
  };
}

const activate = (page, selector) => page.locator(selector).first().evaluate(el => el.click());

async function copyCheck(page, selector) {
  const button = page.locator(selector).first();
  const check = await stable(page, [selector]);
  for (const result of ["pending", "denied", "ok"]) {
    await page.evaluate(value => { window.copyResult = value; }, result);
    await activate(page, selector);
    if (result === "pending") continue;
    const label = result === "ok" ? "Copied" : selector === "#copy" ? "Copy manually" : "Copy failed";
    await page.waitForFunction(([s, expected]) => document.querySelector(s).textContent.trim() === expected,
      [selector, label]);
    if (result === "denied") await page.evaluate(() => window.releaseCopy());
    await check(result);
    assert.equal((await button.textContent()).trim(), label);
  }
}

async function guide(page) {
  await page.locator(".ready .tour").waitFor();
  const fields = ["h3", "p", ".screenshot"].map(item => ".surface:not([hidden]) " + item);
  const sameTour = await stable(page, [".tour", ...fields]);
  const compact = await page.locator("#view-choice").isVisible();
  for (const id of ["floor", "builder", "thread", "inbox", "hq"]) {
    await activate(page, compact ? "#next-view" : "[data-stage-tab=" + id + "]");
    assert.equal(await page.locator("#view-choice").inputValue(), id);
    await sameTour(id);
  }
  await activate(page, fields[2]);
  await page.locator("#full-image").evaluate(img => img.decode());
  const sameImage = await stable(page, ["#viewer", "#zoom", "#close", "#image-pan"]);
  for (const action of ["zoom", "fit"]) {
    await activate(page, "#zoom");
    await sameImage(action);
  }
  await page.keyboard.press("Escape");
  const sameDiagram = await stable(page, [".network", "#node-info h3", "#node-info p", "#node-info code"]);
  for (const node of ["client", "hive", "server"]) {
    await activate(page, "[data-topo=" + node + "]");
    await sameDiagram(node);
  }
  await copyCheck(page, "#copy");
}

async function studio(page, width) {
  await page.locator(".hq-enter-btn").first().waitFor();
  await activate(page, ".topbar-palette-btn");
  const search = page.getByRole("textbox", { name: "Find commands and threads" });
  const sameDialog = await stable(page, [".command-dialog", ".command-dialog input"]);
  for (const query of ["settings", "no-such-sample"]) {
    await search.fill(query);
    await sameDialog("command search");
  }
  await page.keyboard.press("Escape");
  const sameFilter = await stable(page, [".hq-filters", ".hq-filters button", ".hq-approvals"]);
  for (let index = 0; index < 2; index++) {
    await activate(page, ".hq-filters button");
    await sameFilter("active projects");
  }
  await activate(page, ".hq-enter-btn");
  const follow = '[title="Follow the selected agent"]';
  const pin = '[title*="this floor"][aria-pressed]';
  const zoom = ".mob-only[aria-pressed]";
  await page.locator(follow).waitFor();
  const actions = width <= 720 ? [follow, pin, zoom] : [follow, pin];
  const sameRoom = await stable(page, [...actions, '[title="Show or hide session replay"]']);
  for (const action of actions) {
    for (const state of ["true", "false"]) {
      await activate(page, action);
      await sameRoom(action);
      assert.equal(await page.locator(action).first().getAttribute("aria-pressed"), state);
    }
  }
  // Commands act on the current page and name the current state.
  const command = async (query, expected) => {
    await activate(page, ".topbar-palette-btn");
    await search.fill(query);
    await page.getByRole("button", { name: expected }).first().waitFor();
    await page.keyboard.press("Enter");
  };
  await command("session replay", /Open session replay/);
  await command("session replay", /Hide session replay/);
  await command("open settings", /Open settings/);
  await page.locator(follow).waitFor({ state: "hidden" });
  await command("open floor", /Open floor/);
  await page.locator(follow).waitFor();
  await activate(page, '[title^="Customize crew"]');
  const tabs = '[aria-label="Designer tabs"]';
  const sameDesigner = await stable(page, [".designer-dialog", tabs, ".designer-actions",
    ".designer-actions button:first-child", ".designer-actions button:last-child"]);
  await page.locator(tabs + " button").first().focus();
  for (const index of [2, 1]) {
    await page.keyboard.press("ArrowRight");
    assert(await page.locator(tabs + " button:nth-child(" + index + ")").evaluate(el =>
      document.activeElement === el && el.getAttribute("aria-selected") === "true"));
    await sameDesigner("designer tab " + index);
  }
  await page.keyboard.press("Escape");
  const nav = page.locator(width <= 720 ? ".mobile-nav" : ".sidebar");
  await nav.getByRole("button", { name: /Thread/ }).first().click();
  const copy = '[title="Copy full message"]';
  await page.locator(copy).first().waitFor({ state: "attached" });
  await copyCheck(page, copy);
  await activate(page, ".thread-sticky-head .latest-output");
  assert.equal(await page.locator(".thread-main-col .rfs-jump-latest").count(), 0);
  if (width <= 720) await activate(page, ".topbar-crew-btn");
  const menu = width <= 720 ? page.locator(".mob-drawer") : nav;
  await menu.getByRole("button", { name: /preview/i }).first().click();
  await page.locator(".preview-stage").waitFor();
  const samePreview = await stable(page, [".preview-toolbar", ".preview-annotate-bar", ".preview-stage"]);
  for (const name of [/768px/, /390px/, /1440px/, /^Annotate/, /^Arrow$/, /^Annotate/]) {
    await page.getByRole("button", { name }).first().evaluate(el => el.click());
    await samePreview(name.source);
  }
}

try {
  for (const [width, height, font] of [[1366, 900, 16], [390, 844, 24], [320, 560, 32], [667, 375, 16]]) {
    for (const directory of ["docs", "dist"]) {
      const base = resolve(import.meta.dirname, "..", directory);
      const page = await browser.newPage({
        viewport: { width, height }, reducedMotion: "reduce", serviceWorkers: "block"
      });
      page.setDefaultTimeout(6000);
      const errors = [];
      page.on("pageerror", error => errors.push(error.message));
      await page.routeWebSocket("**/*", socket => { errors.push("Unexpected socket"); socket.close(); });
      await page.route("**/*", async route => {
        const url = new URL(route.request().url());
        const file = resolve(base, "." + decodeURIComponent(url.pathname));
        if (url.origin !== origin || !file.startsWith(base + sep)) {
          errors.push("Unexpected request");
          return route.abort();
        }
        await route.fulfill({ path: file });
      });
      await page.addInitScript(() => {
        Object.defineProperty(navigator, "clipboard", { value: {
          writeText() {
            if (window.copyResult === "pending") return new Promise(resolve => { window.releaseCopy = resolve; });
            if (window.copyResult === "denied") return Promise.reject(new Error("Clipboard unavailable"));
            return Promise.resolve();
          }
        } });
      });
      await page.goto(origin + "/index.html");
      await page.evaluate(size => { document.documentElement.style.fontSize = size + "px"; }, font);
      if (directory === "docs") await guide(page);
      else await studio(page, width);
      assert.deepEqual(errors, []);
      await page.close();
      console.log("[ok]", directory, width, height, "root text", font);
    }
  }
} finally {
  await browser.close();
}
