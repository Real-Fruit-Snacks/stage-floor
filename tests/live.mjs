// The studio connected to a T3 Code server: what an update shows, what stays as it is, and where an answer goes.
// layout.mjs runs these checks. The server is a stand-in on 127.0.0.1, and no other connection is allowed.
import assert from "node:assert/strict";
import { activate, fileFor, folder, origin, turns } from "./page.mjs";
import { startT3 } from "./t3-stand-in.mjs";

const project = (id, title) => ({ id, title, workspaceRoot: "/work/" + id });
const thread = (id, title, more = {}) => ({
  id, title, projectId: "p-main", providerInstanceId: "claudeAgent", status: "idle", branch: "main", ...more
});
const approval = (id, command) => ({ id, kind: "command", title: "Run a command", command });
const question = (id, text) => ({
  id, kind: "user_input",
  questions: [{ id: "choice", header: "Choice", question: text, options: [{ label: "Yes" }, { label: "No" }] }]
});

/** The first request is over and the next one is there, in one message. The number of open requests stays the same. */
const replaceRequest = (server, threadId, request) => server.change(
  { kind: "thread.patched", threadId, patch: { pendingRuntimeRequest: null } },
  { kind: "thread.patched", threadId, patch: { pendingRuntimeRequest: request } }
);

/** Answers as Hive. Every connection for news ends after one message, so the studio soon sees what a check changes. */
function answerAsHive(route, hive) {
  const request = route.request();
  const url = new URL(request.url());
  const headers = { "access-control-allow-origin": origin, "access-control-allow-headers": "content-type", "access-control-allow-methods": "DELETE, PATCH, PUT" };
  if (hive.away) return route.abort();
  if (url.pathname.endsWith("/events")) {
    if (hive.held) return hive.held.push(route);
    return route.fulfill({ headers: { ...headers, "content-type": "text/event-stream" }, body: "retry: 200\ndata: {}\n\n" });
  }
  if (request.method() === "DELETE") {
    const [list, id] = url.pathname.split("/").slice(-2).map(decodeURIComponent);
    hive[list] = hive[list].filter(item => item.id !== id);
    return route.fulfill({ headers, json: { deleted: true } });
  }
  if (request.method() === "PATCH") {
    const id = decodeURIComponent(url.pathname.split("/").at(-1));
    const patch = request.postDataJSON();
    hive.patches.push({ id, ...patch });
    hive.tasks = hive.tasks.map(task => task.id === id ? { ...task, ...patch } : task);
    return route.fulfill({ headers, json: { task: hive.tasks.find(task => task.id === id) } });
  }
  if (request.method() === "PUT") {
    const repo = decodeURIComponent(url.pathname.split("/").at(-1));
    hive.rules = { ...hive.rules, [repo]: request.postDataJSON().rules };
    return route.fulfill({ headers, json: { repo, rules: hive.rules[repo] } });
  }
  const query = url.searchParams.get("q");
  if (query) {
    const facts = hive.found ?? hive.facts.filter(({ text }) => text.includes(query));
    hive.searched = query;
    // The studio follows Hive several times while it waits for this.
    return setTimeout(() => route.fulfill({ headers, json: { facts } }).catch(() => {}), hive.searchTakes);
  }
  // The snapshot has only the newest facts.
  const { tasks, facts, newest, rules } = hive;
  return route.fulfill({ headers, json: { dbPath: "sample.db", tasks, facts: facts.slice(0, newest), projectRules: rules, handoffs: [], cronRuns: [] } });
}

/** Runs a check in its own browser context, with its own servers. */
export async function withStudio({ browser, keep }, definitions, check, { settings, time, hive, desktop, width = 1366 } = {}) {
  const servers = [];
  for (const definition of definitions) {
    const server = await startT3(definition);
    await keep(server.close);
    servers.push(server);
  }
  const context = await browser.newContext({ viewport: { width, height: width < 720 ? 480 : 900 }, reducedMotion: "reduce", serviceWorkers: "block" });
  await keep(() => context.close());
  // The question that the browser asks before a site may connect to this computer.
  await context.grantPermissions(["local-network-access"], { origin });
  context.setDefaultTimeout(6000);
  context.setDefaultNavigationTimeout(30000);
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  const allowed = servers.map(({ url }) => new URL(url).host);
  await page.routeWebSocket(url => !allowed.includes(url.host), socket => { errors.push("Unexpected socket"); socket.close(); });
  await page.route("**/*", route => {
    const path = fileFor(route.request().url(), folder("dist"));
    if (path) return route.fulfill({ path });
    if (hive && route.request().url().startsWith("http://127.0.0.1:3774/")) return answerAsHive(route, hive);
    errors.push("Unexpected request to " + route.request().url());
    return route.abort();
  });
  // A check can add a listener that runs right after the studio has heard a message.
  await page.addInitScript(() => {
    window.WebSocket = class extends WebSocket {
      constructor(...from) {
        super(...from);
        window.socket = this;
      }
    };
  });
  if (time) await page.clock.install({ time });
  if (desktop) await page.addInitScript(status => {
    window.__TAURI_INTERNALS__ = {
      transformCallback: () => 1,
      invoke: async command => {
        if (!command.endsWith("_backends") && !command.endsWith("_status")) throw new Error("Not in this test");
        return { isDesktop: true, t3Running: false, t3Source: "not-found", hiveRunning: false, hiveSource: "stopped", hivePort: 3774, ...status, ...window.newStatus };
      }
    };
  }, desktop);
  if (settings) await page.addInitScript(saved => {
    localStorage.setItem("stage-floor:workspace:v1", JSON.stringify({ version: 1, settings: saved }));
  }, settings);
  await page.goto(origin + "/index.html");
  // On a busy computer the studio takes longer to start than a click may wait.
  await page.locator(".topbar-conn-btn").waitFor({ state: "attached", timeout: 30000 });
  if (servers.length) await connect(page, servers[0]);
  await check(page, ...servers, hive);
  assert.deepEqual(errors, []);
}

async function connect(page, server) {
  await activate(page, ".topbar-conn-btn");
  await page.locator("#connect-url").fill(server.url);
  await page.getByRole("button", { name: "Connect", exact: true }).click();
  await server.seen(({ tag }) => tag === "orchestration.subscribeShell", "a subscription to the threads");
}

const view = (page, name) => page.locator(".sidebar .rfs-nav-btn", { hasText: name }).click();
const row = (page, name) => page.locator(".sidebar .roster-row", { hasText: name });
/** Waits until the sidebar shows this thread at work, which means that the update has arrived. */
const atWork = (page, name) => row(page, name).getByText("[run]").waitFor();
/** Opens a menu. The place of one that has closed by itself takes no click for a moment. */
const rightClick = async (page, locator) => {
  await gone(page.locator(".rfs-ctx-cover").last());
  await locator.click({ button: "right" });
};
const gone = locator => locator.waitFor({ state: "hidden" });
const has = (locator, what) => locator.evaluate(el => el === document.activeElement)
  .then(focused => assert(focused, what + " has no focus"));
/** After a menu has closed by itself nothing is chosen, so Enter does nothing. */
const rests = async (page, place = ".stage-main") => {
  await gone(page.getByRole("menu"));
  await turns(page);
  await has(page.locator(place), place);
  await page.keyboard.press("Enter");
  await turns(page);
};
const sampleHive = more => ({
  tasks: [{ id: "tsk-1", col: 1, title: "Sample task", tag: "main", repo: "main", agentId: "t-1" }],
  newest: 2,
  facts: ["Newest", "Middle", "Oldest"].map((name, i) => (
    { id: "f-" + (3 - i), author: "OPERATOR", repo: "all", text: name + " note", timestamp: "10:00" }
  )),
  patches: [],
  searchTakes: 500,
  ...more
});
/** Waits until the studio has used an answer that Hive gave after this. The third answer comes after the second one. */
const synced = async page => {
  for (let i = 0; i < 3; i++) await page.waitForResponse(response => response.url().endsWith("/snapshot"));
  await turns(page);
};

/** Waits until the double has been sent something. What the page shows can come earlier. */
const until = async (done, what) => {
  for (let i = 0; i < 300 && !done(); i++) await new Promise(next => { setTimeout(next, 20); });
  assert(done(), "never sent: " + what);
};
/** The studio hears about the next change. */
const hears = async (page, change) => {
  await page.evaluate(() => {
    window.heard = new Promise(done => { window.socket.addEventListener("message", done, { once: true }); }).then(() => {});
  });
  change();
  await page.evaluate(() => window.heard);
  await turns(page);
};
/** Clicks at this place as soon as the change has closed the menu there, and returns the text of what was pressed. */
const clickAsItCloses = async (page, at, change) => {
  await page.evaluate(([x, y]) => {
    const there = () => document.elementFromPoint(x, y);
    if (!there().closest("[role=menu]")) throw new Error("The menu is somewhere else");
    window.pressed = new Promise(done => {
      new MutationObserver((_, observer) => {
        if (document.querySelector("[role=menu]")) return;
        observer.disconnect();
        const pressed = there();
        pressed.click();
        done(pressed.textContent);
      }).observe(document.body, { childList: true, subtree: true });
    });
  }, at);
  change();
  return page.evaluate(() => window.pressed);
};
/** Presses this button right after Hive's answer with this text, before the studio has drawn what is in it. */
async function pressesLate(page, button, text, change) {
  await button.evaluate((button, text) => {
    const { fetch } = window;
    let newest = 0;
    let follows;
    window.followed = new Promise(done => { follows = done; });
    window.clicked = new Promise(done => {
      window.fetch = async (...request) => {
        const number = String(request[0]).endsWith("/snapshot") && ++newest;
        const response = await fetch(...request);
        const json = response.json.bind(response);
        response.json = async () => {
          const answer = await json();
          if (number) follows();
          // The studio leaves an answer out when it has asked again since.
          if (number === newest && JSON.stringify(answer).includes(text)) queueMicrotask(async () => {
            window.fetch = fetch;
            for (let i = 0; i < 50; i++) await null;
            done(button.disabled);
            button.click();
          });
          return answer;
        };
        return response;
      };
    });
  }, text);
  // By then no request from before is still on its way.
  await page.evaluate(() => window.followed);
  change();
  assert.equal(await page.evaluate(() => window.clicked), false, "the click did not come in between");
}

/** Approves and answers what is open, and checks that this went out once, to this server, for these requests. */
async function answerAll(page, server, { approve, answer }) {
  await page.getByRole("button", { name: "Approve Once" }).click();
  await server.seen(({ payload }) => payload?.decision, "an approval");
  await page.locator(".t3-q-opt", { hasText: "Yes" }).click();
  await page.getByRole("button", { name: "Submit Answer" }).click();
  await server.seen(({ payload }) => payload?.answers, "an answer");
  for (const { threadId } of [approve, answer]) server.patch(threadId, { pendingRuntimeRequest: null, status: "running" });
  await page.getByText("0 pending gates").waitFor();
  const type = "runtime-request.respond";
  const sent = server.commands(type);
  assert.deepEqual(sent, [
    { type, commandId: sent[0].commandId, ...approve, decision: "accept" },
    { type, commandId: sent[1]?.commandId, ...answer, answers: { choice: "Yes" } }
  ]);
}

const waitingThreads = name => [
  thread(name + "-build", name + " build", { pendingRuntimeRequest: approval(name + "-a1", "make " + name) }),
  thread(name + "-plan", name + " plan", { pendingRuntimeRequest: question(name + "-q1", "Use " + name + "?") })
];

const checks = {
  "a new request takes the place of the last one": run => withStudio(run, [
    { name: "one", projects: [project("p-main", "main")], threads: waitingThreads("one") }
  ], async (page, one) => {
    await view(page, "Approvals");
    const command = page.locator(".pocket-triage-cmd");
    const card = page.locator(".t3-question-card");
    await command.getByText("make one").waitFor();
    await card.getByText("Use one?").waitFor();
    replaceRequest(one, "one-build", approval("one-a2", "make again"));
    replaceRequest(one, "one-plan", question("one-q2", "Use it again?"));
    await command.getByText("make again").waitFor();
    await card.getByText("Use it again?").waitFor();
    assert.deepEqual([await command.count(), await card.count()], [1, 1]);
    await answerAll(page, one, {
      approve: { threadId: "one-build", requestId: "one-a2" },
      answer: { threadId: "one-plan", requestId: "one-q2" }
    });
  }),

  "answers go to the server in use": run => withStudio(run, ["one", "two"].map(name => (
    { name, projects: [project("p-main", "main")], threads: waitingThreads(name) }
  )), async (page, one, two) => {
    await view(page, "Approvals");
    const command = page.locator(".pocket-triage-cmd");
    const card = page.locator(".t3-question-card");
    await command.getByText("make one").waitFor();
    await card.getByText("Use one?").waitFor();
    await connect(page, two);
    await command.getByText("make two").waitFor();
    await card.getByText("Use two?").waitFor();
    assert.deepEqual([await command.count(), await card.count()], [1, 1]);
    await one.left();
    const before = one.sent.length;
    await answerAll(page, two, {
      approve: { threadId: "two-build", requestId: "two-a1" },
      answer: { threadId: "two-plan", requestId: "two-q1" }
    });
    assert.deepEqual([one.sent.length, one.connections(), one.commands("runtime-request.respond")], [before, 1, []]);
  }),

  "streamed text appears and a draft stays": run => withStudio(run, [{
    name: "one", projects: [project("p-main", "main")],
    threads: [thread("t-1", "Writer"), thread("t-2", "Reader")],
    messages: { "t-1": [{ id: "m-1", role: "assistant", text: "Once" }] }
  }], async (page, one) => {
    await row(page, "Writer").click();
    let text = "Once";
    /** Streams in two steps, with another thread's update between them, while a message is being written. */
    const streamInto = async (place, field, words) => {
      await page.locator(place).getByText(text).waitFor();
      await field.fill("My draft");
      await field.press("ArrowLeft");
      for (const word of words) {
        one.stream("t-1", "m-1", word);
        text += word;
        await page.locator(place).getByText(text).waitFor();
        one.patch("t-2", { status: word === words[0] ? "running" : "idle" });
        await row(page, "Reader").getByText(word === words[0] ? "[run]" : "[idle]").waitFor();
      }
      await page.keyboard.type("!");
      assert.equal(await field.inputValue(), "My draf!t");
    };
    await view(page, "Thread timeline");
    await streamInto(".thread-main-col .rfs-transcript-shell", page.getByLabel("Reply to Writer"), [" upon", " a time"]);
    await view(page, "Studio floor");
    // The chat follows the thread anew. Its text is on the screen before that.
    const from = one.sent.length;
    await page.getByRole("button", { name: "Live Chat" }).click();
    await one.seen(({ tag }) => tag === "orchestration.subscribeThread", "a new subscription to the thread", from);
    await streamInto(".floor-chat-drawer", page.locator(".composer-input"), [" there", " was a floor"]);
  }),

  "the floor follows its own agents": run => withStudio(run, [{
    name: "one", projects: [project("p-main", "main"), project("p-side", "side")],
    threads: [thread("t-1", "First"), thread("t-9", "Elsewhere", { projectId: "p-side" })]
  }], async (page, one) => {
    await row(page, "First").click();
    await openRoom(page, "main");
    // With reduced motion the room is painted only when it is drawn again.
    await page.evaluate(() => {
      const draw = CanvasRenderingContext2D.prototype.drawImage;
      window.paints = 0;
      CanvasRenderingContext2D.prototype.drawImage = function (...args) {
        if (this.canvas.matches(".studio-canvas")) window.paints++;
        return draw.apply(this, args);
      };
    });
    const paints = async () => {
      await turns(page);
      return page.evaluate(() => window.paints);
    };
    one.patch("t-1", { status: "running" });
    await atWork(page, "First");
    assert(await paints() > 0, "an agent of this room started to work and the room was not painted");

    // Another room is none of its business, also while a replay is on screen.
    const changeElsewhere = async () => {
      const before = await paints();
      for (const status of ["running", "idle"]) {
        one.patch("t-9", { status });
        await row(page, "Elsewhere").getByText(status === "running" ? "[run]" : "[idle]").waitFor();
      }
      return await paints() - before;
    };
    assert.equal(await changeElsewhere(), 0, "updates of another room painted this one");
    const showReplay = page.getByTitle("Show or hide session replay");
    await showReplay.click();
    await page.getByRole("button", { name: "Start replay" }).click();
    await page.getByText("[REPLAY]").waitFor();
    assert.equal(await changeElsewhere(), 0, "updates of another room painted the replay");
    await showReplay.click();
    await gone(page.getByText("[REPLAY]"));

    one.change({ kind: "thread.removed", threadId: "t-1" }, { kind: "thread.updated", thread: thread("t-2", "Second") });
    await row(page, "Second").waitFor();
    assert.equal(await row(page, "First").count(), 0);
    const message = page.locator(".composer-input");
    await page.locator(".studio-canvas").focus();
    const reached = [];
    for (let i = 0; i < 2; i++) {
      await page.keyboard.press("ArrowRight");
      await turns(page);
      reached.push(await message.getAttribute("aria-label"));
    }
    assert(reached.includes("Message Second"), "the arrow keys reach " + reached.join(" and "));
  }, { settings: { floorLayouts: { main: { deskPositions: { "bay-arch": { x: 64, y: 168 } } } } } }),

  "every view shows what changed": run => withStudio(run, [{
    name: "one", projects: [project("p-main", "main"), project("p-side", "side"), project("p-empty", "vacant")],
    threads: [thread("t-1", "First"), thread("t-9", "Elsewhere", { projectId: "p-side" })]
  }], async (page, one) => {
    const ask = (id, request) => one.patch(id, { pendingRuntimeRequest: request });
    const picture = async () => {
      await turns(page);
      return page.locator(".studio-canvas").evaluate(canvas => canvas.toDataURL());
    };
    const differs = async (act, what) => {
      const before = await picture();
      await act();
      await page.waitForFunction(old => document.querySelector(".studio-canvas").toDataURL() !== old, before)
        .catch(() => assert.fail(what + " did not change the picture"));
    };

    // The directory: requests, projects and agents.
    const card = name => page.locator(".hq-suite-card", { has: page.getByLabel("Open floor for " + name, { exact: true }) });
    await card("main").waitFor();
    ask("t-9", approval("a-9", "make side"));
    await page.locator(".hq-approvals", { hasText: "1 request" }).waitFor();
    await card("side").and(page.locator(".has-gate")).waitFor();
    ask("t-9", null);
    await gone(page.locator(".hq-approvals"));
    one.change({ kind: "project.updated", project: project("p-new", "fresh") });
    await card("fresh").waitFor();
    one.change({ kind: "thread.updated", thread: thread("t-3", "Third", { projectId: "p-new" }) });
    await card("fresh").locator(".hq-avatar-btn").waitFor();

    // The sidebar: selection, pin, model and context.
    const first = row(page, "First");
    await first.click();
    await page.locator(".roster-row.is-active", { hasText: "First" }).waitFor();
    await row(page, "Elsewhere").click();
    await page.locator(".roster-row.is-active", { hasText: "Elsewhere" }).waitFor();
    assert.equal(await page.locator(".roster-row.is-active").count(), 1);
    one.patch("t-1", { pinnedAt: "2026-01-05T10:00:00.000Z" });
    await first.getByText("[pin]").waitFor();
    one.patch("t-1", { modelSelection: { instanceId: "claudeAgent", model: "sample-model" } });
    await first.getByText("sample-model · 14%").waitFor();
    one.patch("t-1", { status: "running" });
    await first.getByText("sample-model · 32%").waitFor();
    one.patch("t-1", { status: "idle" });
    await first.getByText("sample-model · 14%").waitFor();

    // The floor: another room, its label, its branch, requests here and elsewhere, the studio and the desks.
    const bar = page.locator(".suite-bar");
    await openRoom(page, "main");
    const label = await bar.locator(".rfs-badge .k").first().textContent();
    await openRoom(page, "side");
    await bar.getByText("side").waitFor();
    assert.notEqual(await bar.locator(".rfs-badge .k").first().textContent(), label);
    await openRoom(page, "main");
    await bar.getByText("main", { exact: true }).first().waitFor();
    one.patch("t-1", { branch: "sample-branch" });
    await bar.getByText("sample-branch").waitFor();
    ask("t-9", approval("a-10", "make side"));
    await bar.getByText("1 gate on other floors").waitFor();
    ask("t-9", null);
    await gone(bar.getByText("on other floors"));
    await first.click();
    ask("t-1", approval("a-1", "make one"));
    await first.getByText("[gate]").waitFor();
    await page.locator(".studio-canvas").focus();
    await page.keyboard.press("Enter");
    await page.getByLabel("Approval gate for First").getByText("make one").waitFor();
    ask("t-1", null);
    await gone(page.getByLabel("Approval gate for First"));
    await differs(() => runCommand(page, "Change studio", 1), "another studio");
    const moveDesks = async () => {
      await page.getByTitle(/^Customize crew/).click();
      await page.getByRole("tab", { name: /Floor Layout/ }).click();
      await page.locator(".designer-dialog .rfs-btn-sm[title]").last().click();
      await page.getByRole("button", { name: "Save Layout" }).click();
    };
    await openRoom(page, "vacant");
    await differs(moveDesks, "a new layout of an empty room");
    await openRoom(page, "main");
    await differs(moveDesks, "a new floor layout");
    await first.click();
    await page.locator(".roster-row.is-active", { hasText: "First" }).waitFor();
    // The room works no longer, but it did at the start of the recording.
    await page.getByTitle("Show or hide session replay").click();
    await differs(() => page.getByRole("button", { name: "Start replay" }).click(), "a replay");
    await page.getByTitle("Show or hide session replay").click();

    // The conversation beside the floor and on its own page: requests, questions and text.
    const conversation = async place => {
      ask("t-1", approval("a-2", "make two"));
      await place.getByText("make two").waitFor();
      ask("t-1", question("q-1", "Which way?"));
      await place.getByText("Which way?").waitFor();
      ask("t-1", null);
      await gone(place.getByText("Which way?"));
    };
    await page.getByRole("button", { name: "Live Chat" }).click();
    await conversation(page.locator(".floor-chat-drawer"));
    await view(page, "Thread timeline");
    await page.getByLabel("Reply to First").waitFor();
    await conversation(page.locator(".thread-main-col"));
    one.patch("t-1", { title: "Between" });
    await page.getByLabel("Reply to Between").waitFor();
    one.patch("t-1", { title: "First" });
    await page.getByLabel("Reply to First").waitFor();

    // The split layout: the row of agents and the conversation.
    await runCommand(page, "Switch to Split layout");
    const strip = page.locator(".strip-card", { hasText: "First" });
    await strip.waitFor();
    one.patch("t-1", { title: "Renamed" });
    await page.locator(".strip-card.is-selected", { hasText: "Renamed" }).waitFor();
    await gone(strip);
    await page.locator(".strip-card", { hasText: "Elsewhere" }).click();
    await page.locator(".strip-card.is-selected", { hasText: "Elsewhere" }).waitFor();
  }),

  "what is sent goes to the thread on screen": run => withStudio(run, [{
    name: "one", projects: [project("p-main", "main")],
    threads: [
      thread("t-1", "First", { pendingRuntimeRequest: approval("a-1", "make one") }),
      thread("t-2", "Other", { pendingRuntimeRequest: approval("a-2", "make two") })
    ]
  }], async (page, one) => {
    const threadsOf = type => one.commands(type).map(({ threadId }) => threadId);
    await row(page, "First").click();
    await view(page, "Thread timeline");
    await page.getByLabel("Reply to First").waitFor();
    await row(page, "Other").click();
    await view(page, "Thread timeline");
    await page.getByLabel("Reply to Other").fill("Hello");
    await page.keyboard.press("Enter");
    await one.seen(({ payload }) => payload?.type === "message.dispatch", "a message");
    assert.deepEqual(threadsOf("message.dispatch"), ["t-2"]);

    await view(page, "Studio floor");
    await row(page, "First").click();
    await page.getByRole("button", { name: "Live Chat" }).click();
    const chat = page.locator(".floor-chat-drawer");
    await chat.getByText("make one").waitFor();
    await row(page, "Other").click();
    await chat.getByText("make two").waitFor();
    await chat.getByRole("button", { name: "Approve Once" }).click();
    await one.seen(({ payload }) => payload?.decision, "an approval");
    assert.deepEqual(one.commands("runtime-request.respond").map(({ threadId, requestId }) => [threadId, requestId]), [["t-2", "a-2"]]);
    one.patch("t-2", { pendingRuntimeRequest: question("q-2", "Go on?") });
    await chat.locator(".t3-q-opt", { hasText: "Yes" }).click();
    await chat.getByRole("button", { name: "Submit Answer" }).click();
    await one.seen(({ payload }) => payload?.answers, "an answer");
    assert.deepEqual(threadsOf("runtime-request.respond"), ["t-2", "t-2"]);
    one.patch("t-2", { pendingRuntimeRequest: null, status: "running" });
    await chat.getByRole("button", { name: /Interrupt|Stop/ }).click();
    await one.seen(({ payload }) => payload?.type === "thread.stop", "a stop");
    assert.deepEqual(threadsOf("thread.stop"), ["t-2"]);
  }),

  "a still room loses its glow and follows the hour": run => withStudio(run, [{
    name: "one", projects: [project("p-main", "main")],
    threads: [thread("t-1", "First", { pendingRuntimeRequest: approval("a-1", "make one") })]
  }], async (page, one) => {
    await view(page, "Approvals");
    await page.getByRole("button", { name: "Approve Once" }).click();
    await one.seen(({ payload }) => payload?.decision, "an approval");
    await view(page, "Studio floor");
    await openRoom(page, "main");
    await turns(page);
    const picture = () => page.locator(".studio-canvas").evaluate(canvas => canvas.toDataURL());
    const changed = async (before, what) => {
      await page.waitForFunction(old => document.querySelector(".studio-canvas").toDataURL() !== old, before)
        .catch(() => assert.fail(what));
      return picture();
    };
    const glowing = await picture();
    await page.clock.fastForward(19_000);
    const calm = await changed(glowing, "the desk still glows after 19 seconds");
    await page.clock.fastForward(61_000);
    await turns(page);
    assert.equal(await picture(), calm);
    await page.clock.fastForward(10 * 60_000);
    await changed(calm, "the sky is still the one of the hour before");
  }, { time: new Date(2026, 0, 5, 16, 52) }),

  "an open context menu keeps the focus": run => withStudio(run, [{
    name: "one", projects: [project("p-main", "main")], threads: [thread("t-1", "First"), thread("t-2", "Other")]
  }], async (page, one) => {
    const focused = () => page.evaluate(() => {
      const { activeElement } = document;
      return activeElement.getAttribute("role") + " " + activeElement.textContent.trim();
    });
    const update = async status => {
      for (const [id, name] of [["t-1", "First"], ["t-2", "Other"]]) {
        one.patch(id, { status });
        await row(page, name).getByText(status === "running" ? "[run]" : "[idle]").waitFor();
      }
      await turns(page);
    };
    const open = async () => {
      await rightClick(page, row(page, "First"));
      await page.getByRole("menu").waitFor();
      assert.match(await focused(), /^menu /);
      for (let i = 0; i < 2; i++) await page.keyboard.press("Tab");
      assert.equal(await focused(), "menuitem Open Thread Timeline");
    };
    await open();
    await update("running");
    assert.equal(await focused(), "menuitem Open Thread Timeline");
    await page.keyboard.press("Enter");
    await page.locator(".stage-main[data-page=thread]").waitFor();
    await gone(page.getByRole("menu"));

    // The arrow keys go on from the item with the focus, and take the focus along.
    await open();
    await page.keyboard.press("ArrowDown");
    assert.equal(await focused(), "menuitem Open Terminal PTY");
    await update("idle");
    assert.equal(await focused(), "menuitem Open Terminal PTY");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("ArrowUp");
    assert.equal(await focused(), "menuitem Open Thread Timeline");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await page.locator(".stage-main[data-page=pty]").waitFor();
    await gone(page.getByRole("menu"));

    // Hovering takes the focus along, so Enter runs the item that has it. Tab stays in the menu.
    await open();
    await page.getByRole("menuitem", { name: /^Stop/ }).hover();
    assert.match(await focused(), /^menuitem Stop/);
    await page.keyboard.press("Tab");
    assert.equal(await focused(), "menuitem Deselect Agent");
    await page.keyboard.press("Shift+Tab");
    assert.match(await focused(), /^menuitem Stop/);
    await page.getByRole("menuitem", { name: "Open Terminal PTY" }).hover();
    await page.keyboard.press("ArrowUp");
    assert.equal(await focused(), "menuitem Open Thread Timeline");
    await page.keyboard.press("Enter");
    await page.locator(".stage-main[data-page=thread]").waitFor();
    await gone(page.getByRole("menu"));

    // Two keys before the next picture are two steps.
    await open();
    await page.evaluate(() => {
      for (let i = 0; i < 2; i++) {
        document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }));
      }
    });
    assert.equal(await focused(), "menuitem Inspect Git Diffs");

    // With the focus elsewhere, Enter belongs to what has it.
    await page.evaluate(() => {
      const outside = document.querySelector(".topbar-palette-btn");
      window.clicked = 0;
      outside.addEventListener("click", event => { event.stopImmediatePropagation(); window.clicked++; }, { capture: true });
      outside.focus();
    });
    await page.keyboard.press("Enter");
    assert.equal(await page.evaluate(() => window.clicked), 1);
    assert.equal(await page.locator(".stage-main").getAttribute("data-page"), "thread");
    assert.deepEqual(one.commands("thread.stop"), []);
  }),

  "a menu that scrolls under the mouse keeps the focus": run => withStudio(run, [{
    name: "one", projects: [project("p-main", "main")], threads: [thread("t-1", "First")]
  }], async (page, one) => {
    await activate(page, ".topbar-crew-btn");
    await page.locator(".mob-drawer").getByText("First").first().dispatchEvent("contextmenu");
    const menu = page.getByRole("menu");
    await menu.waitFor();
    assert(await menu.evaluate(el => el.scrollHeight > el.clientHeight), "the sheet does not scroll");
    // The mouse rests on the middle of an item while the keys scroll the list.
    await menu.getByRole("menuitem", { name: "Settle Thread" }).hover();
    const hovered = await menu.locator("button:hover").textContent();
    await menu.focus();
    for (let i = 0; i < 7; i++) await page.keyboard.press("ArrowDown");
    await page.waitForFunction(old => {
      const item = document.querySelector("[role=menu] button:hover");
      return item && item.textContent !== old;
    }, hovered);
    // Some browsers report the scroll as a mouse that moved by nothing.
    await menu.getByRole("menuitem", { name: "Settle Thread" }).evaluate(item => {
      item.dispatchEvent(new MouseEvent("mousemove", { bubbles: true, movementX: 0, movementY: 0 }));
    });
    await turns(page);
    assert.equal(await page.evaluate(() => document.activeElement.textContent.trim()), "Archive Thread");
    // The item that looks active is the one with the focus.
    const lit = await menu.locator("[role=menuitem]").evaluateAll(items => {
      const plain = getComputedStyle(items.find(item => item !== document.activeElement && !item.matches(":hover"))).borderColor;
      return items.filter(item => getComputedStyle(item).borderColor !== plain).map(item => item.textContent.trim());
    });
    assert.deepEqual(lit, ["Archive Thread"]);
    await page.keyboard.press("Enter");
    await one.seen(({ payload }) => payload?.type?.startsWith("thread."), "a command");
    assert.deepEqual(one.sent.filter(({ payload }) => payload?.type).map(({ payload }) => payload.type), ["thread.archive"]);
  }, { width: 390 }),

  "a closed menu gives the focus back": run => withStudio(run, [{
    name: "one", projects: [project("p-main", "main")],
    threads: [thread("t-1", "First", { runtimeMode: "approval-required" })]
  }], async (page, one) => {
    const menu = page.getByRole("menu");
    const item = name => page.getByRole("menuitem", { name });
    const pin = /^(Pin|Unpin) Thread/;
    const first = row(page, "First");
    const open = async name => {
      await rightClick(page, first);
      await item(name).focus();
    };
    const back = async what => {
      await turns(page);
      assert.equal(await menu.count(), 0);
      assert(await first.evaluate(el => el === document.activeElement), "the row has no focus " + what);
    };
    await open(pin);
    await page.keyboard.press("Escape");
    await back("after Escape");

    // The key is still down when the row gets the focus, and must not run the row too.
    await open(pin);
    for (let i = 0; i < 4; i++) await page.keyboard.down("Enter");
    await page.keyboard.up("Enter");
    await one.seen(({ payload }) => payload?.type?.startsWith("thread."), "a command");
    await back("after an action");
    assert.equal(one.sent.filter(({ payload }) => payload?.type?.startsWith("thread.")).length, 1);
    assert.equal(await page.locator(".roster-row.is-active").count(), 0, "the held key selected the row");
    // Another key that goes up first changes nothing.
    await open(pin);
    await page.keyboard.down("Shift");
    await page.keyboard.down("Enter");
    await page.keyboard.up("Shift");
    for (let i = 0; i < 3; i++) await page.keyboard.down("Enter");
    await back("while a key is down");
    assert.equal(await page.locator(".roster-row.is-active").count(), 0, "the held key selected the row");
    // The window does not hear of a key that goes up elsewhere.
    await page.evaluate(() => window.dispatchEvent(new Event("blur")));
    await page.keyboard.down("Enter");
    await page.locator(".roster-row.is-active", { hasText: "First" }).waitFor();
    await page.keyboard.up("Enter");
    await page.keyboard.press("Enter");
    await gone(page.locator(".roster-row.is-active"));

    // The same for a question that the held key opened.
    await open("Delete Thread...");
    for (let i = 0; i < 3; i++) await page.keyboard.down("Enter");
    await page.keyboard.up("Enter");
    assert.equal(await page.locator("dialog[open]").count(), 1, "the held key answered the question");
    await page.keyboard.press("Escape");
    await back("after a question");

    await open("Delete Thread...");
    await page.keyboard.press("Enter");
    await page.locator("dialog[open]").getByRole("button", { name: "Cancel" }).click();
    await back("after a dialog");

    // The permissions say which one is in use. A shortcut of the browser moves nothing.
    await open(pin);
    const modes = page.getByRole("menuitemradio");
    const checked = page.getByRole("menuitemradio", { checked: true });
    assert.deepEqual([await modes.count(), await checked.allTextContents()], [3, ["Supervision: [gate] strict gate"]]);
    for (const key of ["Control", "Alt", "Meta"]) {
      const taken = await item(pin).evaluate((el, name) => !el.dispatchEvent(new KeyboardEvent("keydown", {
        key: "ArrowDown", bubbles: true, cancelable: true, ctrlKey: name === "Control", altKey: name === "Alt", metaKey: name === "Meta"
      })), key);
      assert.equal(taken, false, "the menu took an arrow with " + key);
    }
    await page.keyboard.press("Escape");
  }),

  "a menu closes with its thread": run => withStudio(run, [{
    name: "one", projects: [project("p-main", "main")],
    threads: [thread("t-1", "First", { status: "running" }), thread("t-2", "Other", { status: "running" })]
  }], async (page, one) => {
    const stop = page.getByRole("menuitem", { name: /^Stop/ });
    const openAtStop = async name => {
      await rightClick(page, row(page, name));
      await stop.focus();
    };
    await openAtStop("First");
    one.change({ kind: "thread.removed", threadId: "t-2" });
    await gone(row(page, "Other"));
    assert.equal(await stop.count(), 1, "the menu closed for another thread");
    one.change({ kind: "thread.removed", threadId: "t-1" });
    await gone(row(page, "First"));
    await page.keyboard.press("Enter");
    await turns(page);
    assert.deepEqual([await stop.count(), one.commands("thread.stop")], [0, []]);
    // It stays closed when the thread comes back, and works again when it is opened again.
    one.change({ kind: "thread.updated", thread: thread("t-1", "First", { status: "running" }) });
    await row(page, "First").waitFor();
    assert.equal(await stop.count(), 0);
    await openAtStop("First");
    await page.keyboard.press("Enter");
    await one.seen(({ payload }) => payload?.type === "thread.stop", "a stop");
    assert.deepEqual(one.commands("thread.stop").map(({ threadId }) => threadId), ["t-1"]);
  }),

  "a menu closes when its floor is gone or has another number": run => withStudio(run, [{
    name: "one", projects: ["one", "two", "three"].map(name => project("p-" + name, name)), threads: []
  }], async (page, one) => {
    const card = name => page.locator(".hq-suite-card", { has: page.getByLabel("Open floor for " + name, { exact: true }) });
    const open = async (name, label) => {
      await rightClick(page, page.getByLabel("Open floor for " + name, { exact: true }));
      await page.getByRole("menuitem", { name: `Open ${label} floor` }).focus();
    };
    const remove = async name => {
      one.change({ kind: "project.removed", projectId: "p-" + name });
      await gone(card(name));
    };
    await open("two", "F3");
    one.change({ kind: "project.updated", project: project("p-four", "four") });
    await card("four").waitFor();
    assert.equal(await page.getByRole("menu").count(), 1, "the menu closed for another floor");
    await remove("one");
    assert.equal(await page.getByRole("menu").count(), 0, "the menu still says F3");
    await rests(page);
    await open("two", "F2");
    await remove("two");
    assert.equal(await page.getByRole("menu").count(), 0, "the menu of a removed floor is open");
    await page.keyboard.press("Enter");
    await turns(page);
    assert.equal(await page.locator(".studio-canvas").count(), 0);
  }),

  "an open room takes its new number and colours": run => withStudio(run, [{
    name: "one", projects: [project("p-one", "one"), project("p-two", "two")], threads: [thread("t-1", "First", { projectId: "p-two" })]
  }], async (page, one) => {
    await row(page, "First").waitFor();
    await openRoom(page, "two");
    const label = text => page.locator(".suite-bar .rfs-badge .k", { hasText: text }).first();
    await label("F3").waitFor();
    await turns(page);
    const picture = () => page.locator(".studio-canvas").evaluate(canvas => canvas.toDataURL());
    const before = await picture();
    one.change({ kind: "project.removed", projectId: "p-one" });
    await label("F2").waitFor();
    await turns(page);
    assert.notEqual(await picture(), before);
  }),

  "a fact goes to the agent that the menu names": run => withStudio(run, [{
    name: "one", projects: [project("p-main", "main")], threads: [thread("t-1", "First"), thread("t-2", "Other")]
  }], async (page, one) => {
    const load = name => page.getByRole("menuitem", { name: `Load into ${name} Composer` });
    const open = async name => {
      await view(page, "memory");
      // A shorter list would scroll the sidebar back, and scrolling closes the menu as well.
      await page.locator(".sb-scroll").evaluate(el => el.scrollTo(0, 0));
      await turns(page);
      await rightClick(page, page.locator(".breaker-row", { hasText: "Sample note" }));
      await load(name).focus();
    };
    await row(page, "Other").click();
    await page.locator(".composer-input").fill("My draft");
    await view(page, "memory");
    await page.getByPlaceholder(/Pin/).fill("Sample note");
    await page.keyboard.press("Enter");
    await open("Other");
    one.patch("t-1", { status: "running" });
    await atWork(page, "First");
    assert.equal(await load("Other").count(), 1, "the menu closed for another thread");
    one.change({ kind: "thread.removed", threadId: "t-2" });
    await gone(row(page, "Other"));
    await page.keyboard.press("Enter");
    await turns(page);
    assert.equal(await page.getByRole("menu").count(), 0);
    await view(page, "Studio floor");
    assert.equal(await page.getByLabel("Message Director").inputValue(), "My draft");
    await open("Director");
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => document.querySelector(".composer-input")?.value === "Context fact [OPERATOR]: Sample note");
  }),

  "a question that is out of date takes no answer": run => withStudio(run, [{
    name: "one", projects: [project("p-main", "main")], threads: [thread("t-1", "First"), thread("t-2", "Other")]
  }], async (page, one, hive) => {
    const dialog = page.locator("dialog[open]");
    const outdated = async what => {
      await dialog.getByText("This has changed since you were asked").waitFor().catch(() => assert.fail("no notice: " + what));
      assert.equal(await dialog.getByRole("button", { name: /^Delete/ }).count(), 0);
      await dialog.getByRole("button", { name: "Close" }).click();
      await gone(dialog);
    };
    const task = more => { hive.tasks = [{ ...hive.tasks[0], ...more }]; };
    await view(page, "Tasks");
    const askTask = () => page.getByLabel("Delete tsk-1").click();
    await askTask();
    task({ priority: "p0" });
    await synced(page);
    assert.equal(await dialog.getByRole("button", { name: "Delete task" }).count(), 1, "another priority ended the question");
    await dialog.getByRole("button", { name: "Delete task" }).focus();
    task({ title: "Renamed task" });
    await dialog.getByText("This has changed").waitFor();
    await has(dialog, "the question");
    await page.keyboard.press("Enter");
    await outdated("another title");
    await askTask();
    await dialog.getByText("Renamed task").waitFor();
    task({ agentId: "t-2" });
    await outdated("another owner");
    assert.equal(hive.tasks.length, 1);

    await view(page, "memory");
    await page.getByLabel("Delete fact f-3").click();
    await dialog.getByText("Newest note").waitFor();
    hive.facts[0] = { ...hive.facts[0], text: "Corrected note" };
    await outdated("another text");
    assert.equal(hive.facts.length, 3);
    await page.getByLabel("Delete fact f-3").click();
    await dialog.getByRole("button", { name: "Delete fact" }).click();
    await gone(page.getByText("Corrected note"));
    assert.deepEqual(hive.facts.map(({ id }) => id), ["f-2", "f-1"]);

    // The click comes right after the message, before the studio has drawn what is new.
    const clickAfterMessage = async (control, change) => {
      await control.evaluate(button => {
        window.clicked = new Promise(done => {
          window.socket.addEventListener("message", () => { button.click(); done(button.isConnected); }, { once: true });
        });
      });
      change();
      assert.equal(await page.evaluate(() => window.clicked), false, "the click did not come in between");
      await turns(page);
    };
    await rightClick(page, row(page, "First"));
    await page.getByRole("menuitem", { name: "Delete Thread..." }).click();
    await clickAfterMessage(dialog.getByRole("button", { name: "Delete Thread" }), () => one.patch("t-1", { title: "Renamed" }));
    await outdated("another name");
    await rightClick(page, row(page, "Renamed"));
    await clickAfterMessage(page.getByRole("menuitem", { name: "Archive Thread" }), () => one.patch("t-1", { title: "Last" }));
    assert.equal(await page.getByRole("menu").count(), 0);
    assert.deepEqual(one.sent.filter(({ payload }) => payload?.type?.startsWith("thread.")), []);
    // The opener of a menu can go while a question is open.
    await rightClick(page, row(page, "Last"));
    await page.getByRole("menuitem", { name: "Delete Thread..." }).click();
    one.change({ kind: "thread.removed", threadId: "t-1" });
    await outdated("a removed thread");
    await rests(page);
  }, { settings: { syncHive: true }, hive: sampleHive() }),

  "a question of a view ends when what yes acts on changes": run => withStudio(run, [{
    name: "one", projects: [project("p-main", "main"), project("p-side", "side")],
    threads: [thread("t-1", "First", { status: "running", activeRunId: "run-1", branch: "fix", worktreePath: "/work/before" })],
    messages: { "t-1": [] },
    checkpoints: [0, 1, 2].map(n => ({ id: "c-" + n, ordinalWithinScope: n, scopeId: "s-1", status: "ready", files: [{ path: `file-${n}.ts` }] }))
  }], async (page, one) => {
    const dialog = page.locator(".is-destructive[open]");
    const patch = more => () => one.patch("t-1", more);
    /** The question stays when something else changes, and takes no answer once this has changed. */
    const ends = async (ask, yes, changes) => {
      for (const [what, change] of Object.entries(changes)) {
        await ask();
        const answer = dialog.getByRole("button", { name: yes });
        await answer.waitFor();
        await hears(page, () => one.change({ kind: "project.updated", project: project("p-" + what, what) }));
        assert.equal(await answer.count(), 1, `${yes} ended for another project`);
        change();
        await dialog.getByText("This has changed since you were asked").waitFor().catch(() => assert.fail(`${yes} did not notice: ${what}`));
        assert.equal(await answer.count(), 0);
        await dialog.getByRole("button", { name: "Close" }).click();
        await gone(dialog);
      }
    };
    await row(page, "First").click();
    await view(page, "Git changes");
    await ends(async () => {
      await page.getByRole("button", { name: "Drop Worktree..." }).click();
      await dialog.getByText("/work/").waitFor();
    }, "Drop Worktree", {
      "the folder of the project": () => one.change({ kind: "project.updated", project: { ...project("p-main", "main"), workspaceRoot: "/work/moved" } }),
      "another folder": patch({ worktreePath: "/work/after" }),
      "another project": patch({ projectId: "p-side" })
    });
    await view(page, "Thread timeline");
    await ends(() => page.getByRole("button", { name: "Rollback..." }).first().click(), "Rollback Checkpoint", {
      "a new folder": patch({ worktreePath: "/work/last" }),
      "another scope": () => one.checkpoint("t-1", { id: "c-0", ordinalWithinScope: 0, scopeId: "s-2", status: "ready", files: [{ path: "file-0.ts" }] }),
      "other files": () => one.checkpoint("t-1", { id: "c-0", ordinalWithinScope: 0, scopeId: "s-2", status: "ready", files: [{ path: "other.ts" }] })
    });
    await view(page, "Terminals");
    await ends(() => page.getByRole("button", { name: "Clear", exact: true }).last().click(), "Clear terminal", {
      "another name": patch({ title: "Second" })
    });
    await runCommand(page, "Edit the floor and crew in Designer");
    await ends(() => page.getByRole("button", { name: "Reset Look" }).click(), "Reset appearance", {
      "the name of the agent": patch({ title: "Third" })
    });
    await page.getByRole("tab", { name: /layout/i }).click();
    await ends(() => page.getByRole("button", { name: "Reset Layout" }).click(), "Reset layout", {
      "another title": () => one.change({ kind: "project.updated", project: project("p-main", "elsewhere") })
    });
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Split", exact: true }).click();
    await ends(() => page.getByRole("button", { name: "Kill..." }).click(), "Terminate Bay", {
      "the next run": patch({ activeRunId: "run-2" })
    });
    // The same in a menu.
    await page.getByRole("button", { name: "Studio", exact: true }).click();
    await rightClick(page, row(page, "Third"));
    await page.getByRole("menuitem", { name: /^Stop/ }).focus();
    one.patch("t-1", { activeRunId: "run-3" });
    await rests(page);
    const acts = ["thread.stop", "checkpoint.rollback"];
    assert.deepEqual(one.sent.filter(({ tag, payload }) => acts.includes(payload?.type) || /removeWorktree/.test(tag)), []);
  }),

  "a menu of a task on a second server stays open": run => withStudio(run, [
    { name: "one", projects: [project("p-main", "main")], threads: [thread("t-1", "First")] },
    { name: "two", projects: [project("p-far", "far")], threads: [thread("t-9", "Distant", { projectId: "p-far" })] }
  ], async (page, one, two, hive) => {
    await activate(page, ".topbar-conn-btn");
    await page.locator("#connect-url").fill(two.url);
    await page.getByRole("button", { name: "Add second server" }).click();
    await row(page, "Distant").waitFor();
    await view(page, "Tasks");
    await page.getByRole("combobox", { name: "Assign agent for tsk-1" }).click();
    await page.getByRole("option", { name: /Distant/ }).click();
    await page.waitForFunction(() => document.querySelector("[aria-label='Assign agent for tsk-1']").textContent.includes("Distant"));
    await synced(page);
    await rightClick(page, page.getByText("Sample task", { exact: true }));
    const open = page.getByRole("menuitem", { name: "Open Distant Thread" });
    await open.waitFor();
    await synced(page);
    assert.equal(await open.count(), 1, "the menu closed by itself");
    two.patch("t-9", { title: "Renamed" });
    await gone(open);
    assert.match(hive.tasks[0].agentId, /::t-9$/);
  }, { settings: { syncHive: true }, hive: sampleHive() }),

  "a server on another port can be removed": run => withStudio(run, [], async page => {
    const dialog = page.locator("dialog[open]");
    await view(page, "Settings");
    await page.getByRole("button", { name: /^Remove profile .*3775/ }).click();
    await turns(page);
    assert.equal(await dialog.getByRole("button", { name: "Remove profile" }).count(), 1, "out of date at once");
    // The app asks for the port again when its window gets the focus.
    await page.evaluate(() => {
      window.newStatus = { t3Port: 3776 };
      window.dispatchEvent(new Event("focus"));
    });
    await dialog.getByText("This has changed since you were asked").waitFor();
    await dialog.getByRole("button", { name: "Close" }).click();
    await page.getByRole("button", { name: /^Remove profile .*3776/ }).click();
    await dialog.getByRole("button", { name: "Remove profile" }).click();
    await gone(page.getByRole("button", { name: /^Remove profile .*377/ }));
  }, { settings: { offlineStartup: true }, desktop: { t3Port: 3775 } }),

  "a menu and a question stay open in the sandbox": run => withStudio(run, [], async page => {
    const dialog = page.locator("dialog[open]");
    const stays = async (what, there) => {
      await there.waitFor();
      await turns(page);
      assert.equal(await there.count(), 1, "closed by itself: " + what);
      assert.equal(await page.getByText("This has changed since you were asked").count(), 0, "out of date: " + what);
      await page.keyboard.press("Escape");
      await gone(there);
    };
    const menu = page.getByRole("menu");
    await view(page, "Tasks");
    // The floor of its agent is archived.
    await rightClick(page, page.getByText("Compact 42 hive events into SQLite WAL"));
    await stays("a task", menu);
    await page.getByLabel("Delete tsk-3").click();
    await stays("Delete task", dialog);
    await view(page, "memory");
    await page.getByLabel("Delete fact f-14").click();
    await stays("Delete fact", dialog);
    await rightClick(page, page.locator(".breaker-row", { hasText: "RFC 7636" }).first());
    await stays("a fact", menu);
    await view(page, "Studio floor");
    const agent = page.locator(".sidebar .roster-row", { hasText: "Architect" });
    await rightClick(page, agent);
    await stays("an agent", menu);
    await rightClick(page, agent);
    await page.getByRole("menuitem", { name: "Delete Thread..." }).click();
    await stays("Delete thread", dialog);
    const floor = page.getByLabel("Open floor for stage-floor", { exact: true });
    await rightClick(page, floor);
    await stays("a floor", menu);
    await rightClick(page, floor);
    await page.getByRole("menuitem", { name: "Delete floor…" }).click();
    await stays("Delete floor", dialog);
    await agent.click();
    await view(page, "Git changes");
    await page.getByRole("button", { name: "Drop Worktree..." }).click();
    await stays("Drop worktree", dialog);
    await view(page, "Thread timeline");
    await page.getByRole("button", { name: "Rollback..." }).first().click();
    await stays("Rollback", dialog);
    await view(page, "Terminals");
    await page.getByRole("button", { name: "Clear", exact: true }).last().click();
    await stays("Clear terminal", dialog);
    await view(page, "schedules");
    await page.getByRole("button", { name: /^Delete / }).first().click();
    await stays("Delete schedule", dialog);
    await page.getByRole("button", { name: "Split", exact: true }).click();
    await page.getByRole("button", { name: "Kill..." }).click();
    await stays("Terminate", dialog);
  }, { settings: { offlineStartup: true, archivedFloors: ["t3-mcp-hive"] } }),

  "a click meant for a menu that closed presses nothing behind it": run => withStudio(run, [{
    name: "one", projects: [project("p-main", "main")],
    threads: [thread("t-1", "First", { pendingRuntimeRequest: approval("a-1", "make one") }), thread("t-2", "Other")]
  }], async (page, one) => {
    await view(page, "Approvals");
    const approve = page.getByRole("button", { name: "Approve Once" });
    const { x, y, width, height } = await approve.boundingBox();
    const at = [x + width / 2, y + height / 2];
    // The menu of the other thread is over the button.
    await row(page, "Other").evaluate((el, [x, y]) => {
      el.dispatchEvent(new MouseEvent("contextmenu", { clientX: x - 20, clientY: y - 12, bubbles: true, cancelable: true }));
    }, at);
    await page.getByRole("menu").waitFor();
    await turns(page);
    assert.equal(await clickAsItCloses(page, at, () => one.patch("t-2", { title: "Renamed" })), "");
    await turns(page);
    assert.deepEqual(one.commands("runtime-request.respond"), []);
    // After a menu that was closed by hand the button works at once.
    await rightClick(page, approve);
    await page.getByRole("menu").waitFor();
    await page.keyboard.press("Escape");
    await gone(page.getByRole("menu"));
    assert.equal(await page.locator(".rfs-ctx-cover").count(), 0, "a menu that was closed by hand still takes clicks");
    await approve.click();
    await one.seen(({ payload }) => payload?.decision, "an approval");
  }),

  "a long press opens the menu of what is there when it ends": run => withStudio(run, [{
    name: "one", projects: [project("p-main", "main"), project("p-side", "side")],
    threads: [thread("t-1", "First", { status: "running", activeRunId: "run-1" }), thread("t-2", "Other")]
  }], async (page, one) => {
    const drawer = page.locator(".mob-drawer-backdrop");
    const menu = page.getByRole("menu");
    await activate(page, ".topbar-crew-btn");
    // The time that a press takes is up when the check says so.
    await page.evaluate(() => {
      const { setTimeout } = window;
      window.setTimeout = (run, ms, ...more) => ms === 520 ? (window.pressEnds = run, 0) : setTimeout(run, ms, ...more);
    });
    const press = async (place, change) => {
      await place.evaluate(el => {
        const touch = new Touch({ identifier: 1, target: el, clientX: 90, clientY: 300 });
        el.dispatchEvent(new TouchEvent("touchstart", { bubbles: true, cancelable: true, touches: [touch], changedTouches: [touch] }));
      });
      await hears(page, change);
      await page.evaluate(() => window.pressEnds());
      await turns(page);
    };
    // Remembers the cover, so that the check does not depend on the half second that it lasts.
    await page.evaluate(() => {
      new MutationObserver(changes => {
        window.cover = changes.flatMap(change => [...change.addedNodes]).find(node => node.className === "rfs-ctx-cover") ?? window.cover;
      }).observe(document.body, { childList: true, subtree: true });
    });
    const inDrawer = name => drawer.locator(".roster-row", { hasText: name });
    await press(inDrawer("First"), () => one.patch("t-1", { title: "Renamed", activeRunId: "run-2" }));
    assert.equal(await menu.getAttribute("aria-label"), "Renamed · main");
    // A tap that is on its way when the menu closes stays in the drawer, and presses nothing there.
    await turns(page);
    const { x, y, width, height } = await page.getByRole("menuitem", { name: "Target on Floor" }).boundingBox();
    const at = [x + width / 2, y + height / 2];
    assert.equal(await clickAsItCloses(page, at, () => one.patch("t-1", { activeRunId: "run-3" })), "");
    // The next menu opens above the place that still takes clicks.
    await page.evaluate(() => document.querySelector("dialog[open]").append(window.cover.cloneNode()));
    await press(inDrawer("Renamed"), () => one.patch("t-1", { title: "Last" }));
    await page.getByRole("menuitem", { name: "Delete Thread..." }).click();
    await page.locator("dialog[open]").getByText('DELETE THREAD "LAST"?').waitFor();
    await page.locator("dialog[open]").getByRole("button", { name: "Cancel" }).click();
    await press(inDrawer("Other"), () => one.change({ kind: "thread.removed", threadId: "t-2" }));
    assert.equal(await menu.count(), 0, "a menu for a thread that is gone");
    // The same for a floor.
    await page.keyboard.press("Escape");
    await gone(drawer);
    const floor = name => page.locator(".hq-suite-card", { hasText: name });
    await press(floor("side"), () => one.change({ kind: "project.updated", project: project("p-side", "beside") }));
    assert.match(await menu.getAttribute("aria-label"), /beside/);
    await page.keyboard.press("Escape");
    await gone(menu);
    await press(floor("beside"), () => one.change({ kind: "project.removed", projectId: "p-side" }));
    assert.equal(await menu.count(), 0, "a menu for a floor that is gone");
  }, { width: 390 }),

  "a corrected fact does not come back with its old text": run => withStudio(run, [{
    name: "one", projects: [project("p-main", "main")], threads: [thread("t-1", "First")]
  }], async (page, one, hive) => {
    const [newest, middle, oldest] = hive.facts = hive.facts.map((fact, i) => ({ ...fact, updatedAt: 10 - i }));
    hive.newest = 1;
    // Every search here is a slow one, which looked before the correction.
    hive.found = [middle];
    const note = page.locator(".breaker-row", { hasText: "Middle note" });
    const listed = (text, limit) => page.waitForFunction(text => document.querySelector(".stage-main").textContent.includes(text), text, limit);
    await view(page, "memory");
    await page.getByLabel("Search shared facts").fill("Middle");
    await note.getByText("Middle note", { exact: true }).waitFor();
    const corrected = { ...middle, text: "Middle note, corrected", updatedAt: 20 };
    hive.facts = [corrected, newest, oldest];
    await listed(corrected.text);
    // Newer facts push it out of the list.
    hive.facts = [{ ...newest, id: "f-9", text: "Later note", updatedAt: 21 }, corrected, newest, oldest];
    await synced(page);
    await page.waitForResponse(response => response.url().includes("q=Middle"));
    await turns(page);
    assert.match(await note.textContent(), /Middle note, corrected/);
    await page.getByLabel("Delete fact f-2").click();
    await page.locator("dialog[open]").getByText("Remove “Middle note, corrected” from Hive.").waitFor();
    await page.keyboard.press("Escape");

    // The search can also be ahead of the list, and the list keeps what it has found.
    const search = page.getByLabel("Search shared facts");
    await search.fill("");
    hive.newest = 3;
    hive.facts = [corrected, newest, oldest];
    await note.waitFor();
    hive.found = [{ ...middle, text: "Middle note, last", updatedAt: 30 }];
    await search.fill("Middle");
    await listed("Middle note, last");
    // At once, without news from Hive,
    hive.held = [];
    while (!hive.held.length) await page.waitForTimeout(50);
    await search.fill("");
    await page.getByText("Newest note", { exact: true }).waitFor();
    assert.match(await note.textContent(), /Middle note, last/);
    // and also with the next news.
    const news = hive.held;
    delete hive.held;
    for (const route of news) answerAsHive(route, hive);
    await synced(page);
    assert.match(await note.textContent(), /Middle note, last/);
    // When Hive was away only the new one counts, also with an older database.
    hive.away = true;
    await page.getByText(/Hive stopped answering/).first().waitFor();
    delete hive.away;
    // The studio looks for it again after three seconds.
    await listed(corrected.text, { timeout: 20000 });
  }, { settings: { syncHive: true }, hive: sampleHive() }),

  "a title and rules that are being typed stay": run => withStudio(run, [{
    name: "one", projects: [project("p-main", "main")], threads: [thread("t-1", "First")]
  }], async (page, one, hive) => {
    const field = page.getByLabel("Edit task tsk-1");
    const task = more => { hive.tasks = [{ ...hive.tasks[0], ...more }]; };
    await view(page, "Tasks");
    await page.getByText("Sample task", { exact: true }).dblclick();
    await field.fill("My ");
    // The card is made anew in the other column.
    const moved = async change => {
      const card = await field.elementHandle();
      await change();
      await page.waitForFunction(old => !old.isConnected, card);
    };
    await moved(() => task({ col: 0 }));
    await field.waitFor();
    await has(field, "the field");
    await page.keyboard.type("own ");
    await moved(() => task({ col: 1 }));
    await moved(() => page.getByRole("button", { name: "Ready", exact: true }).click());
    await field.waitFor();
    await page.keyboard.type("title");
    assert.equal(await field.inputValue(), "My own title");
    await synced(page);
    await moved(() => task({ archived: true }));
    task({ archived: false });
    await field.waitFor();
    assert.equal(await field.inputValue(), "My own title");
    // To press Edit again changes nothing.
    await page.getByRole("button", { name: "Edit tsk-1" }).click();
    await turns(page);
    assert.equal(await field.inputValue(), "My own title");
    await field.press("Enter");
    await page.getByText("My own title", { exact: true }).waitFor();
    await until(() => hive.patches.at(-1)?.title === "My own title", "the title");
    await synced(page);

    // A card that moves leaves the focus in the field where it is, also when nobody has typed in the title.
    await page.getByRole("button", { name: "Edit tsk-1" }).click();
    await has(field, "the field");
    const other = page.getByLabel(/^Add a task/);
    await other.fill("buy ");
    await moved(() => task({ col: 0 }));
    await field.waitFor();
    await page.keyboard.type("milk");
    assert.deepEqual([await other.inputValue(), await field.inputValue()], ["buy milk", "My own title"]);
    // The draft ends with its card.
    await field.fill("Lost title");
    const [card] = hive.tasks;
    await moved(() => { hive.tasks = []; });
    hive.tasks = [card];
    await page.getByText("My own title", { exact: true }).waitFor();
    assert.equal(await field.count(), 0);

    await view(page, "memory");
    const rules = page.getByLabel("Project rules for main");
    const save = page.getByRole("button", { name: "Save Rules" });
    const shows = text => page.waitForFunction(text => document.querySelector("[aria-label^='Project rules']").value === text, text);
    hive.rules = { main: "First rules" };
    await shows("First rules");
    await rules.fill("My rules");
    hive.rules = { main: "Second rules" };
    await page.getByText("Someone else has saved other rules for main.").waitFor();
    assert.deepEqual([await rules.inputValue(), await save.isDisabled()], ["My rules", true]);
    await page.getByRole("button", { name: "Use my rules" }).click();
    await until(() => hive.rules.main === "My rules", "my rules");
    await synced(page);
    assert.equal(await rules.inputValue(), "My rules");
    await rules.fill("Other rules");
    hive.rules = { main: "Third rules" };
    await page.getByRole("button", { name: "Show the new rules" }).click();
    await shows("Third rules");
    await rules.fill("Fourth rules");
    await save.click();
    await until(() => hive.rules.main === "Fourth rules", "the fourth rules");
    await synced(page);
    await rules.fill("Late rules");
    await pressesLate(page, save, "Fifth rules", () => { hive.rules = { main: "Fifth rules" }; });
    await page.getByText("Someone else has saved other rules for main.").waitFor();
    await synced(page);
    assert.equal(hive.rules.main, "Fifth rules");
  }, { settings: { syncHive: true }, hive: sampleHive() }),

  "a title that changed meanwhile is not lost": run => withStudio(run, [{
    name: "one", projects: [project("p-main", "main")], threads: [thread("t-1", "First")]
  }], async (page, one, hive) => {
    const field = page.getByLabel("Edit task tsk-1");
    const save = page.getByRole("button", { name: "Save", exact: true });
    const rename = title => { hive.tasks = [{ ...hive.tasks[0], title }]; };
    const edit = async title => {
      await rightClick(page, page.getByText(title, { exact: true }));
      await page.getByRole("menuitem", { name: "Edit Title" }).click();
      await turns(page);
      await has(field, "the field");
      assert.equal(await field.inputValue(), title);
    };
    await view(page, "Tasks");
    await edit("Sample task");
    // Nothing is typed yet, so the field takes the new title.
    rename("Second title");
    await page.waitForFunction(() => document.querySelector("[aria-label='Edit task tsk-1']").value === "Second title");
    await field.fill("My title");
    rename("Third title");
    await page.getByText("This task is now called “Third title”.").waitFor();
    assert(await save.isDisabled());
    await page.keyboard.press("Enter");
    await turns(page);
    assert.deepEqual([hive.patches, await field.inputValue()], [[], "My title"]);
    await page.getByRole("button", { name: "Use my title" }).click();
    await page.getByText("My title", { exact: true }).waitFor();
    await edit("My title");
    await field.fill("Last title");
    await page.keyboard.press("Enter");
    await page.getByText("Last title", { exact: true }).waitFor();
    await until(() => hive.patches.length === 2, "the last title");

    // Save comes right after Hive's answer, before the studio has drawn the title in it.
    await edit("Last title");
    await field.fill("Late title");
    await pressesLate(page, save, "Fourth title", () => rename("Fourth title"));
    await page.getByText("This task is now called “Fourth title”.").waitFor();
    assert.deepEqual(hive.patches, [{ id: "tsk-1", title: "My title" }, { id: "tsk-1", title: "Last title" }]);
  }, { settings: { syncHive: true }, hive: sampleHive() }),

  "Enter does nothing after a menu closed by itself": run => withStudio(run, [{
    name: "one", projects: [project("p-main", "main"), project("p-two", "two"), project("p-three", "three")],
    threads: [thread("t-1", "First", { pendingRuntimeRequest: approval("a-1", "make one") })]
  }], async (page, one, hive) => {
    const menu = page.getByRole("menu");
    await openRoom(page, "two");
    await view(page, "Approvals");
    await rightClick(page, page.getByRole("button", { name: "Approve Once" }));
    await menu.waitFor();
    one.change({ kind: "project.removed", projectId: "p-two" });
    await rests(page);
    assert.deepEqual(one.commands("runtime-request.respond"), []);
    // Escape is an answer, so the focus goes back.
    await rightClick(page, page.getByRole("button", { name: "Approve Once" }));
    await menu.waitFor();
    await page.keyboard.press("Escape");
    await turns(page);
    await has(page.getByRole("button", { name: "Approve Once" }), "the button");

    await view(page, "Tasks");
    for (const [col, name] of [[1, "Ready"], [0, "Director Assign"]]) {
      hive.tasks = [{ ...hive.tasks[0], col, title: "Sample task" }];
      const button = page.getByRole("button", { name, exact: true });
      await rightClick(page, button);
      await menu.waitFor();
      hive.tasks = [{ ...hive.tasks[0], title: "Renamed task" }];
      await rests(page);
      await synced(page);
      assert.deepEqual([hive.patches, await button.count()], [[], 1]);
    }

    // The room says its number in the menu.
    await view(page, "Studio floor");
    await openRoom(page, "three");
    const canvas = page.locator(".studio-canvas");
    await canvas.click({ button: "right", position: { x: 3, y: 3 } });
    await menu.getByText("F3 · three").waitFor();
    one.patch("t-1", { pendingRuntimeRequest: null, status: "running" });
    await atWork(page, "First");
    assert.equal(await menu.count(), 1, "the menu closed for another room");
    one.change({ kind: "project.removed", projectId: "p-main" });
    await gone(menu).catch(() => assert.fail("the menu still says F3"));
    await rests(page);
  }, { settings: { syncHive: true }, hive: sampleHive() }),

  "a long press gives the focus to what was pressed": run => withStudio(run, [{
    name: "one", projects: [project("p-main", "main")], threads: [thread("t-1", "First")]
  }], async (page, one) => {
    const drawer = page.locator(".mob-drawer-backdrop");
    const press = name => drawer.locator(".roster-row", { hasText: name }).evaluate(el => {
      const touch = new Touch({ identifier: 1, target: el, clientX: 90, clientY: 300 });
      el.dispatchEvent(new TouchEvent("touchstart", { bubbles: true, cancelable: true, touches: [touch], changedTouches: [touch] }));
    });
    await activate(page, ".topbar-crew-btn");
    await press("First");
    await page.getByRole("menu").waitFor();
    await page.keyboard.press("Escape");
    await turns(page);
    await has(drawer.locator(".roster-row", { hasText: "First" }), "the row");
    await press("First");
    await page.getByRole("menu").waitFor();
    one.patch("t-1", { title: "Renamed" });
    await rests(page, ".mob-drawer-backdrop");
    assert.equal(await drawer.count(), 1, "Enter closed the drawer");
  }, { width: 390 }),

  "a floor that is gone gets no other name": run => withStudio(run, [{
    name: "one", projects: [project("p-one", "one"), project("p-two", "two")], threads: []
  }], async (page, one) => {
    const dialog = page.locator("dialog[open]");
    await page.getByLabel("Actions for two").click();
    await page.getByRole("menuitem", { name: "Rename floor…" }).click();
    await dialog.getByText("[F3]").waitFor();
    await dialog.getByRole("textbox").fill("Another name");
    one.change({ kind: "project.removed", projectId: "p-one" });
    await dialog.getByText("[F2]").waitFor();
    assert.equal(await dialog.getByRole("textbox").inputValue(), "Another name");
    one.change({ kind: "project.removed", projectId: "p-two" });
    await dialog.getByText("This floor is gone").waitFor();
    await page.keyboard.press("Enter");
    assert(await dialog.getByRole("button", { name: "Save Name" }).isDisabled());
    assert.equal(await dialog.count(), 1);
  }),

  "a menu follows its task and its fact in Hive": run => withStudio(run, [{
    name: "one", projects: [project("p-main", "main")], threads: [thread("t-1", "First"), thread("t-2", "Other")]
  }], async (page, one, hive) => {
    const menu = page.getByRole("menu");
    const open = async text => {
      await rightClick(page, page.getByText(text, { exact: true }));
      await menu.waitFor();
    };
    const closes = what => gone(menu).catch(() => assert.fail("the menu is still open: " + what));
    const stays = async what => {
      await synced(page);
      assert.equal(await menu.count(), 1, "the menu closed: " + what);
    };
    const task = more => { hive.tasks = [{ ...hive.tasks[0], ...more }]; };
    await view(page, "Tasks");
    await open("Sample task");
    await page.getByRole("menuitem", { name: "Open First Thread" }).waitFor();
    task({ priority: "p0" });
    await stays("another priority");
    task({ title: "Renamed task" });
    await closes("another title");
    task({ title: "Sample task" });
    await open("Sample task");
    task({ agentId: "t-2" });
    await closes("another owner");
    await open("Sample task");
    task({ archived: true });
    await closes("an archived task");
    task({ archived: false });
    await open("Sample task");
    hive.tasks = [];
    await closes("a removed task");

    await view(page, "memory");
    await open("Newest note");
    await stays("a fact");
    hive.facts[0] = { ...hive.facts[0], text: "Newest note, corrected" };
    await closes("another text");
    await row(page, "First").click();
    await open("Newest note, corrected");
    await page.getByRole("menuitem", { name: "Load into First Composer" }).waitFor();
    one.patch("t-1", { title: "Renamed" });
    await closes("another name of the agent");
    await open("Newest note, corrected");
    hive.facts = hive.facts.slice(1);
    hive.newest = 1;
    await closes("a removed fact");
    // Only the search finds an old one.
    const old = page.getByText("Oldest note", { exact: true });
    assert.equal(await old.count(), 0);
    await page.getByLabel("Search shared facts").fill("Oldest");
    await open("Oldest note");
    await stays("a found fact");
    await page.getByRole("menuitem", { name: "Delete Fact" }).click();
    await page.locator("dialog[open]").getByText("Remove “Oldest note” from Hive.").waitFor();
    hive.facts.push({ ...hive.facts.at(-1), id: "f-4", text: "Oldest of all" });
    await page.locator("dialog[open]").getByRole("button", { name: "Delete fact" }).click();
    await page.getByText("Oldest of all", { exact: true }).waitFor();
    await gone(old);
    await open("Oldest of all");
    hive.facts.pop();
    await closes("a found fact that was removed");

    // One single piece of news, which arrives while a search is under way.
    hive.held = [];
    while (!hive.held.length) await page.waitForTimeout(50);
    hive.newest = 0;
    await page.getByLabel("Search shared facts").fill("Middle");
    while (hive.searched !== "Middle") await page.waitForTimeout(20);
    hive.facts = [{ ...hive.facts[0], text: "Middle note, corrected" }];
    const news = hive.held;
    const next = page.waitForRequest(request => request.url().endsWith("/events"));
    hive.held = [];
    for (const route of news) await route.fulfill({
      headers: { "access-control-allow-origin": origin, "content-type": "text/event-stream" }, body: "retry: 200\ndata: {}\n\n"
    });
    await next;
    await page.getByText("Middle note, corrected", { exact: true }).waitFor();
  }, {
    settings: { syncHive: true },
    hive: sampleHive()
  }),

  "a dialog shows what changed while it was closed": run => withStudio(run, [{
    name: "one", projects: [project("p-main", "main")], threads: [thread("t-1", "First")]
  }], async (page, one) => {
    const spawn = () => page.getByRole("button", { name: "+ Spawn" }).click();
    const agents = page.locator(".command-dialog").getByRole("button", { name: /^\[bay \d+\] Focus/ });
    const places = page.getByRole("option", { name: /main|side/ });
    const openPlaces = () => page.locator("dialog[open]").getByRole("combobox").filter({ hasText: "main" }).click();
    await row(page, "First").waitFor();
    await activate(page, ".topbar-palette-btn");
    await agents.filter({ hasText: "First" }).waitFor();
    await page.keyboard.press("Escape");
    await spawn();
    await openPlaces();
    assert.equal(await places.count(), 1);
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await gone(page.locator("dialog[open]"));

    one.change(
      { kind: "project.updated", project: project("p-side", "side") },
      { kind: "thread.patched", threadId: "t-1", patch: { title: "Renamed" } }
    );
    await row(page, "Renamed").waitFor();
    await activate(page, ".topbar-palette-btn");
    await agents.filter({ hasText: "Renamed" }).waitFor();
    assert.equal(await agents.filter({ hasText: "First" }).count(), 0);
    await page.keyboard.press("Escape");
    await spawn();
    await openPlaces();
    assert.equal(await places.count(), 2);
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await activate(page, ".topbar-conn-btn");
    assert.equal(await page.locator("#connect-url").inputValue(), one.url);
  })
};

/** Finds a command by its name and runs it, or one further down the list. */
async function runCommand(page, name, index = 0) {
  await activate(page, ".topbar-palette-btn");
  await page.getByRole("textbox", { name: "Find commands and threads" }).fill(name);
  await page.locator(".command-dialog").getByRole("button", { name }).nth(index).click();
}

async function openRoom(page, title) {
  await runCommand(page, "Open floor · " + title);
  await page.locator(".studio-canvas").waitFor();
}

/** One function for each check, so that they can run side by side. */
export const liveChecks = browser => Object.entries(checks).map(([name, check]) => async keep => {
  await check({ browser, keep });
  console.log("[ok] live:", name);
});
