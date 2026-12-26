// Run after pnpm build. Each viewport gets an isolated, offline sandbox.
import assert from "node:assert/strict";
import { availableParallelism } from "node:os";
import { resolve } from "node:path";
import { chromium } from "playwright-core";
import { liveChecks } from "./live.mjs";
import { activate, fileFor, folder, origin, turns, within } from "./page.mjs";

const browser = await chromium.launch();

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

// A finger moves the terminal's own lines, and the page stays where it is.
async function terminalTouch(page) {
  await activate(page, ".topbar-palette-btn");
  await page.getByRole("textbox", { name: "Find commands and threads" }).fill("open terminals");
  await page.getByRole("button", { name: /Open terminals/i }).first().waitFor();
  await page.keyboard.press("Enter");
  const screen = page.locator(".xterm-screen").first();
  await screen.waitFor();
  await page.locator(".xterm-helper-textarea").first().focus();
  for (let index = 0; index < 40; index++) {
    await page.keyboard.type("line " + index);
    await page.keyboard.press("Enter");
  }
  const lastLine = moved => page.waitForFunction(([from, wanted]) => {
    const rows = document.querySelector(".xterm-rows").innerText.replace(/\u00a0/g, " ");
    const last = Number([...rows.matchAll(/line (\d+)/g)].at(-1)?.[1] ?? -1);
    return wanted === "earlier" ? last >= 0 && last < from : last === from;
  }, [39, moved]);
  await lastLine("latest");
  await screen.scrollIntoViewIfNeeded();
  const pageTop = () => page.locator(".stage-main").evaluate(el => el.scrollTop);
  const before = await pageTop();
  const { x, y, height } = await screen.boundingBox();
  const cdp = await page.context().newCDPSession(page);
  const drag = async (from, to) => {
    const at = part => [{ x: x + 60, y: y + height * part }];
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: at(from) });
    for (let step = 1; step <= 10; step++) {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: at(from + (to - from) * step / 10) });
    }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  };
  await drag(0.2, 0.7);
  await lastLine("earlier");
  await drag(0.7, 0.2);
  await lastLine("latest");
  assert.equal(await pageTop(), before);
}

// The Hive badge follows its connection. In the desktop app the services card follows the window as well.
async function hiveState(desktop) {
  const context = await browser.newContext({ viewport: { width: 1366, height: 900 }, reducedMotion: "reduce", serviceWorkers: "block" });
  context.setDefaultTimeout(6000);
  context.setDefaultNavigationTimeout(30000);
  // Two tabs that add a task at the same moment.
  await context.addInitScript(() => { const now = Date.now; Date.now = () => now() - now() % 1000; });
  const page = await context.newPage();
  let hive = "running";
  const stored = {
    tasks: [{ id: "tsk-1", col: 0, title: "First sample", tag: "queued", repo: "stage-floor" }],
    facts: [{ id: "f-1", author: "OPERATOR", repo: "all", text: "First sample note", timestamp: "10:00" }]
  };
  let streams = 0;
  let slowStreams = 0;
  let connected;
  const open = new Promise(done => { connected = done; });
  await context.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.origin === origin) {
      return route.fulfill({ path: resolve(folder("dist"), "." + url.pathname) });
    }
    if (url.origin !== "http://127.0.0.1:3774" || hive === "stopped") return route.abort();
    // One more message, then an open connection. The data does not arrive in the time that the studio waits.
    if (hive === "slow" && (!url.pathname.endsWith("/events") || slowStreams++)) return;
    // Playwright allows every page when this header is missing.
    if (hive === "refusing") return route.fulfill({ status: 403, headers: { "access-control-allow-origin": "null" } });
    const headers = { "access-control-allow-origin": origin, "access-control-allow-headers": "content-type" };
    if (route.request().method() === "POST") {
      const item = route.request().postDataJSON();
      const list = stored[url.pathname.split("/").pop()];
      if (!list.some(({ id }) => id === item.id)) list.unshift(item);
      return route.fulfill({ headers, status: 201, json: { task: item, fact: item } });
    }
    if (!url.pathname.endsWith("/events")) {
      return route.fulfill({ headers, json: { dbPath: "sample.db", ...stored, handoffs: [], cronRuns: [] } });
    }
    // The first stream ends while Hive still answers. The second stays open until Hive stops.
    if (++streams === 2) return connected(route);
    return route.fulfill({ headers: { ...headers, "content-type": "text/event-stream" }, body: "retry: 200\ndata: {}\n\n" });
  });
  if (desktop) await page.addInitScript(() => {
    window.sampleHive = { hiveRunning: true, hiveSource: "managed" };
    window.__TAURI_INTERNALS__ = {
      transformCallback: () => 1,
      invoke: async command => {
        if (!command.endsWith("_backends") && !command.endsWith("_status")) throw new Error("Not in this test");
        return { isDesktop: true, t3Running: false, t3Source: "not-found", t3Port: 3773, hivePort: 3774, ...window.sampleHive };
      }
    };
  });
  await page.goto(origin + "/index.html");
  const view = (name, tab = page) => tab.locator(".sidebar").getByRole("button", { name }).first().click();
  await view(/Settings/);
  const badge = (text, options) => page.locator("label[for=hive-api-url] + .rfs-badge", { hasText: text }).waitFor(options);
  const service = text => desktop && page.locator(".breaker-row", { hasText: "Hive :3774" }).getByText(text).waitFor();
  if (!desktop) await page.getByRole("button", { name: "Sync", exact: true }).click();
  await badge("[live]");
  await service("[up]");
  const stream = await within(6, "The second connection to Hive", open);
  await badge("[live]");
  hive = "stopped";
  if (desktop) await page.evaluate(() => { window.sampleHive = { hiveRunning: false, hiveSource: "exited" }; });
  await stream.abort();
  await badge("[offline]");
  await page.locator(".rfs-toast", { hasText: "New tasks and facts are sent when it returns" }).waitFor();
  await service("[down]");

  // What is added meanwhile stays on the board and reaches Hive, also after a reload.
  const addTask = async (tab, title) => {
    await view(/Tasks/, tab);
    await tab.getByLabel(/^Add a task/).fill(title);
    await tab.keyboard.press("Enter");
    await tab.getByText(title, { exact: true }).waitFor();
  };
  const saved = (tab, text) => tab.waitForFunction(text => JSON.stringify(localStorage).includes(text), text);
  const titles = ["First sample", "Added while Hive was down"];
  const second = desktop ? null : await context.newPage();
  if (second) {
    await second.goto(origin + "/index.html");
    await view(/Tasks/, second);
  }
  await addTask(page, titles[1]);
  await view(/memory/i);
  await page.getByPlaceholder(/Pin/).fill("Pinned while Hive was down");
  await page.keyboard.press("Enter");
  if (second) {
    titles.push("Added in a second tab");
    await saved(second, "Pinned while Hive was down");
    await addTask(second, titles[2]);
    await saved(page, titles[2]);
    await second.close();
    const refused = page.waitForEvent("requestfailed", request => request.url().endsWith("/snapshot"));
    await page.reload();
    await refused;
  }
  hive = "running";
  if (desktop) await page.evaluate(() => {
    window.sampleHive = { hiveRunning: true, hiveSource: "external" };
    window.dispatchEvent(new Event("focus"));
  });
  await view(/Settings/);
  await badge("[live]");
  await service("[up]");
  await view(/Tasks/);
  for (const title of titles) await page.getByText(title, { exact: true }).waitFor();
  await view(/memory/i);
  for (const text of ["First sample note", "Pinned while Hive was down"]) await page.getByText(text).first().waitFor();
  assert.deepEqual([stored.tasks.length, stored.facts.length], [titles.length, 2]);

  // The note about a policy for every agent, a fact from the memory page and one from the Director all go to Hive.
  // Two made in the same millisecond stay two.
  await page.evaluate(() => { const time = Date.now(); Date.now = () => time; });
  const made = [];
  const twice = async (add, text) => {
    for (let i = 0; i < 2; i++) {
      const post = page.waitForRequest(request => request.method() === "POST" && request.url().endsWith("/facts")
        && !made.includes(request.postDataJSON().id));
      await add();
      const fact = (await post).postDataJSON();
      assert.match(fact.text, text);
      made.push(fact.id);
    }
  };
  const write = async (field, text) => {
    await field.fill(text);
    await page.keyboard.press("Enter");
  };
  await view(/routing/i);
  await twice(() => page.getByRole("button", { name: "Apply Tier Policies" }).click(),
    /^Applied model & thinking tier policy to \d+ active bays?$/);
  await view(/memory/i);
  await twice(() => write(page.getByPlaceholder(/Pin/), "Pinned twice"), /^Pinned twice$/);
  await view(/floor/i);
  await twice(() => write(page.getByLabel("Message Director"), "remember: told twice"), /^told twice$/);
  await page.locator(".ticker-msg", { hasText: "Director" }).waitFor();

  // After a refusal the studio shows the reason and comes back by itself.
  await view(/Settings/);
  hive = "refusing";
  await badge("[offline]");
  await page.locator("#hive-address-hint + [role=status]", { hasText: "STAGEFLOOR_HIVE_ALLOWED_ORIGINS=" + origin }).waitFor();
  hive = "running";
  // The studio asks again after three seconds.
  await badge("[live]", { timeout: 15000 });

  // One answer that takes too long is asked for again, although the connection stays open.
  hive = "slow";
  await badge("[offline]");
  hive = "running";
  await badge("[live]", { timeout: 15000 });
  await context.close();
  console.log("[ok]", desktop ? "desktop" : "web", "Hive state");
}

/** Typing a message must draw the composer and not the whole studio. React reports each commit to this hook. */
async function typing() {
  const base = folder("dist");
  const page = await browser.newPage({ viewport: { width: 1366, height: 900 }, reducedMotion: "reduce", serviceWorkers: "block" });
  await page.route("**/*", route => route.fulfill({ path: resolve(base, "." + new URL(route.request().url()).pathname) }));
  await page.addInitScript(() => {
    const components = [0, 11, 14, 15]; // function, forwardRef, memo, memo of a plain function
    window.drawn = 0;
    const count = (fiber, before) => {
      if (components.includes(fiber.tag) && fiber.flags & 1) window.drawn++;
      if (before && fiber.child === before.child) return; // nothing below was touched
      for (let child = fiber.child; child; child = child.sibling) count(child, child.alternate);
    };
    window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
      supportsFiber: true, renderers: new Map(), inject: () => 1, checkDCE() {}, onCommitFiberUnmount() {}, onPostCommitFiberRoot() {},
      onCommitFiberRoot(_id, root) { count(root.current, root.current.alternate); }
    };
  });
  await page.goto(origin + "/index.html");
  await page.locator(".composer-input").click();
  await turns(page);
  const first = await page.evaluate(() => window.drawn);
  await page.evaluate(() => { window.drawn = 0; });
  await page.keyboard.type("hello");
  await turns(page);
  const perLetter = await page.evaluate(() => window.drawn / 5);
  assert(first > 100, "the hook saw only " + first + " components of the first page");
  assert(perLetter >= 1 && perLetter < 30, "one letter drew " + perLetter + " components");

  // Two handoffs of the same millisecond are two: when one is done, the other one stays open.
  await page.evaluate(() => { const time = Date.now(); Date.now = () => time; });
  await page.locator(".sidebar").getByRole("button", { name: /memory/i }).first().click();
  for (const note of ["First note", "Second note"]) {
    await page.getByLabel("Handoff note").fill(note);
    await page.keyboard.press("Enter");
    await page.getByText(note, { exact: true }).waitFor();
  }
  const open = page.getByRole("button", { name: "Done", exact: true });
  assert.equal(await open.count(), 2);
  await open.first().click();
  await turns(page);
  assert.equal(await open.count(), 1);
  await page.close();
  console.log("[ok]", "typing draws", perLetter, "components");
}

async function layout([width, height, font], directory) {
  const page = await browser.newPage({
    viewport: { width, height }, reducedMotion: "reduce", serviceWorkers: "block", hasTouch: width === 390
  });
  page.setDefaultTimeout(6000);
  page.setDefaultNavigationTimeout(30000);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.routeWebSocket("**/*", socket => { errors.push("Unexpected socket"); socket.close(); });
  await page.route("**/*", async route => {
    const path = fileFor(route.request().url(), folder(directory));
    if (!path) {
      errors.push("Unexpected request");
      return route.abort();
    }
    await route.fulfill({ path });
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
  if (directory === "dist" && width === 390) await terminalTouch(page);
  assert.deepEqual(errors, []);
  await page.close();
  console.log("[ok]", directory, width, height, "root text", font);
}

// The checks share nothing but the browser, so several run at the same time. The longest ones start first.
const sizes = [[1366, 900, 16], [390, 844, 24], [320, 560, 32], [667, 375, 16]];
const checks = [
  ...[false, true].map(desktop => () => hiveState(desktop)),
  ...["dist", "docs"].flatMap(directory => sizes.map(size => () => layout(size, directory))),
  typing,
  ...liveChecks(browser)
];
try {
  const workers = await Promise.allSettled(Array.from({ length: Math.min(6, Math.max(2, availableParallelism())) }, async () => {
    // Not every wait in a page has a limit of its own.
    for (let check = checks.shift(); check; check = checks.shift()) await within(120, "A check", check());
  }));
  const failed = workers.flatMap(({ reason }) => reason ?? []);
  if (failed.length) throw failed.length === 1 ? failed[0] : new AggregateError(failed, failed.length + " checks failed");
} finally {
  await browser.close();
}
