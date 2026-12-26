// The desktop bridge, the Hive client and the local launcher. Nothing here needs Tauri, T3 Code or a network.
import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import type { AddressInfo } from "node:net";
import { emit } from "@tauri-apps/api/event";
import { mockIPC } from "@tauri-apps/api/mocks";
import {
  ensureDesktopBackends, getDesktopBackendStatus, listenDesktopEvents, openExternalUrl,
  registerGateNotificationActions, sendDesktopGateNotification, stopManagedDesktopBackends
} from "../src/engine/desktop-bridge.ts";
import { requestOperatorNotificationPermission, sendOperatorNotification } from "../src/engine/notify.ts";
import {
  fetchHiveConfigs, fetchHiveSnapshot, hiveAckHandoff, hiveCreateDvrSession, hiveCreateTask, hiveDeleteDvrSession,
  hiveDeleteFact, hiveDeleteTask, hiveGetDvrEvents, hiveListDvrSessions, hivePatchTask, hivePinFact, hivePostHandoff,
  hiveRecordCronRun, hiveRecordDvrEvent, hiveSaveProjectRules, searchHiveFacts, setActiveHiveUrl, subscribeHive
} from "../src/transport/hive-client.ts";
import { openHiveDb } from "../server/hive-mcp/db.mjs";
import { createHiveHttpServer } from "../server/hive-mcp/http-api.mjs";
import { startT3 } from "./t3-stand-in.mjs";

/** Sets a global for one test and puts the old value back afterwards. */
function setGlobal(t: TestContext, name: string, value: unknown) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, name, previous);
    else delete (globalThis as Record<string, unknown>)[name];
  });
}

type Call = { cmd: string; args: any };

/** A page inside the desktop app. `answer` stands in for the Rust side and may throw to refuse a command. */
function desktopPage(t: TestContext, answer: (call: Call) => unknown, permission = "granted", asked = permission) {
  const calls: Call[] = [];
  const shown: { title: string; options: any }[] = [];
  const opened: string[][] = [];
  class FakeNotification {
    static permission = permission;
    static async requestPermission() { return asked; }
    constructor(title: string, options: unknown) { shown.push({ title, options }); }
  }
  const page: any = {
    crypto: globalThis.crypto, Notification: FakeNotification, open: (...args: string[]) => { opened.push(args); }
  };
  setGlobal(t, "window", page);
  mockIPC((cmd, args) => {
    calls.push({ cmd, args });
    return answer({ cmd, args });
  }, { shouldMockEvents: true });
  return { calls, opened, page, shown };
}

const backends = {
  isDesktop: true, t3Running: false, t3Source: "none", t3Port: 3773, hiveRunning: true, hiveSource: "managed", hivePort: 3774
};

test("The desktop bridge does nothing outside the desktop app", async t => {
  const opened: string[][] = [];
  const quiet = async () => {
    assert.equal(await getDesktopBackendStatus(), null);
    assert.equal(await ensureDesktopBackends(true), null);
    assert.equal(await stopManagedDesktopBackends(), null);
    assert.equal(await sendDesktopGateNotification("Gate", "Approve"), false);
    (await listenDesktopEvents({ onBackendsUpdated: () => assert.fail("no events") }))();
    (await registerGateNotificationActions(() => assert.fail("no actions")))();
  };
  await quiet();
  assert.equal(await openExternalUrl("https://stage.example"), false, "no page to open it from");
  setGlobal(t, "window", { open: (...args: string[]) => { opened.push(args); } });
  await quiet();
  assert.equal(await openExternalUrl(" https://stage.example/a?b=1 "), true);
  assert.deepEqual(opened, [["https://stage.example/a?b=1", "_blank", "noopener,noreferrer"]]);
});

test("The desktop bridge calls the commands of the Rust shell and survives a refusal", async t => {
  const { calls } = desktopPage(t, () => backends);
  assert.deepEqual(await getDesktopBackendStatus(), backends);
  assert.deepEqual(await ensureDesktopBackends(), backends);
  assert.deepEqual(await ensureDesktopBackends(true), backends);
  assert.deepEqual(await stopManagedDesktopBackends(), backends);
  assert.deepEqual(calls, [
    { cmd: "get_desktop_backend_status", args: {} },
    { cmd: "ensure_headless_backends", args: { lanMode: false } },
    { cmd: "ensure_headless_backends", args: { lanMode: true } },
    { cmd: "stop_managed_backends", args: {} }
  ]);
  // Every command the page calls exists in the shell.
  const shell = fs.readFileSync(path.resolve(import.meta.dirname, "../src-tauri/src/lib.rs"), "utf8");
  for (const { cmd } of [...calls, { cmd: "open_external_url" }]) {
    assert.match(shell, new RegExp(`#\\[tauri::command\\]\\s+(async )?fn ${cmd}\\(`), cmd);
  }

  desktopPage(t, () => { throw new Error("refused"); });
  assert.equal(await getDesktopBackendStatus(), null);
  assert.equal(await ensureDesktopBackends(), null);
  assert.equal(await stopManagedDesktopBackends(), null);
});

test("The desktop bridge passes on service updates until it is told to stop", async t => {
  desktopPage(t, () => null);
  const seen: unknown[] = [];
  const stop = await listenDesktopEvents({ onBackendsUpdated: status => seen.push(status) });
  await emit("stagefloor://backends-updated", backends);
  await emit("stagefloor://backends-updated", null);
  assert.deepEqual(seen, [backends], "an update without a status is ignored");
  stop();
  await emit("stagefloor://backends-updated", backends);
  assert.equal(seen.length, 1);
});

test("Only web links leave the desktop app", async t => {
  const { calls, opened } = desktopPage(t, () => null);
  for (const url of ["file:///C:/Windows/win.ini", "javascript:alert(1)", "t3code://pair", "not a link", ""]) {
    assert.equal(await openExternalUrl(url), false, url);
  }
  assert.deepEqual([calls.length, opened.length], [0, 0]);
  assert.equal(await openExternalUrl("http://stage.example"), true);
  assert.deepEqual(calls, [{ cmd: "open_external_url", args: { url: "http://stage.example/" } }]);
  assert.equal(opened.length, 0);

  const refused = desktopPage(t, () => { throw new Error("no browser"); });
  assert.equal(await openExternalUrl("https://stage.example"), true);
  assert.equal(refused.opened[0][0], "https://stage.example/", "the page opens it instead");
});

test("A gate notification carries its gate and is sent only with permission", async t => {
  setGlobal(t, "navigator", { userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64)" });
  const desktop = desktopPage(t, () => null);
  assert.equal(await sendDesktopGateNotification("Gate", "Approve?", { gateId: "gate-1", agentId: "ORCH-01" }), true);
  assert.equal(await sendOperatorNotification("Done", "Finished", true), true);
  const [gate, plain] = desktop.shown;
  assert.equal(gate.title, "Gate");
  assert.equal(gate.options.actionTypeId, "stagefloor-gate-actions");
  assert.deepEqual(gate.options.extra, { gateId: "gate-1", agentId: "ORCH-01" });
  assert.equal(gate.options.icon, undefined);
  assert.equal(plain.options.actionTypeId, undefined, "no buttons without a gate");
  assert.equal(plain.options.extra, undefined);
  assert.equal(await requestOperatorNotificationPermission(), "granted");

  setGlobal(t, "navigator", { userAgent: "Mozilla/5.0 (Linux; Android 16)" });
  const phone = desktopPage(t, () => false, "default", "granted");
  assert.equal(await sendDesktopGateNotification("Gate", "Approve?"), true, "asks, then sends");
  assert.equal(phone.shown[0].options.icon, "ic_studio");

  const denied = desktopPage(t, () => false, "default", "denied");
  assert.equal(await sendDesktopGateNotification("Gate", "Approve?"), false);
  assert.equal(await requestOperatorNotificationPermission(), "denied");
  assert.equal(denied.shown.length, 0);

  desktopPage(t, () => { throw new Error("refused"); }, "default");
  assert.equal(await sendDesktopGateNotification("Gate", "Approve?"), false);
});

test("Notification buttons reach the studio with their gate until it stops listening", async t => {
  // Windows and macOS have no channels, and must still get the buttons.
  const { calls, page } = desktopPage(t, ({ cmd }) => {
    if (cmd.endsWith("create_channel")) throw new Error("unsupported");
    return null;
  });
  const seen: unknown[] = [];
  const stop = await registerGateNotificationActions(ev => seen.push(ev));
  const actions = calls.find(call => call.cmd.endsWith("register_action_types"))!.args.types[0];
  assert.equal(actions.id, "stagefloor-gate-actions");
  assert.deepEqual(actions.actions.map((item: { id: string }) => item.id), ["approve-once", "deny-gate"]);
  const listener = calls.find(call => call.cmd.endsWith("register_listener"))!.args;
  assert.equal(listener.event, "actionPerformed");
  let index = 0;
  const press = (message: unknown) => page.__TAURI_INTERNALS__.runCallback(listener.handler.id, { index: index++, message });
  press({ actionId: "approve-once", notification: { extra: { gateId: "gate-1", agentId: "ORCH-01" } } });
  press({ actionId: "deny-gate", notification: { extra: { gateId: 7 } } });
  press({ actionId: "tap" });
  assert.deepEqual(seen, [
    { actionId: "approve-once", gateId: "gate-1", agentId: "ORCH-01" },
    { actionId: "deny-gate", gateId: undefined, agentId: undefined },
    { actionId: "tap", gateId: undefined, agentId: undefined }
  ]);
  stop();
  press({ actionId: "approve-once", notification: { extra: { gateId: "gate-2" } } });
  assert.equal(seen.length, 3);
  assert.ok(calls.some(call => call.cmd.endsWith("remove_listener")));

  // The channel and the buttons are set up once. A second listener only listens.
  const before = calls.length;
  (await registerGateNotificationActions(() => {}))();
  assert.deepEqual(calls.slice(before).map(call => call.cmd.split("|")[1]), ["register_listener", "remove_listener"]);

  desktopPage(t, () => { throw new Error("refused"); });
  (await registerGateNotificationActions(() => assert.fail("not listening")))();
});

test("The Hive client reads back what it saved", async t => {
  setGlobal(t, "window", { setTimeout, clearTimeout });
  const db = openHiveDb(":memory:");
  const srv = createHiveHttpServer(db, { entryScriptPath: "index.mjs", port: 0 });
  t.after(async () => {
    setActiveHiveUrl(null);
    await srv.close();
    db.close();
  });
  setActiveHiveUrl((await srv.listen()).url);
  // Slashes, spaces and signs in an id or a project must not change the address.
  const id = "a/b ?c#d%20é";

  assert.equal((await hivePinFact({ id, author: "ORCH-01", repo: "stage-floor", text: "Use the sandbox & samples" }))?.id, id);
  assert.deepEqual((await searchHiveFacts("sandbox & samples"))?.map(fact => fact.id), [id]);
  assert.deepEqual(await searchHiveFacts("nothing like it"), []);
  assert.equal(await hiveDeleteFact(id), true);
  assert.equal(await hiveDeleteFact(id), false);

  assert.equal((await hiveCreateTask({ id, title: "Check the build", priority: "p1", col: 0 }))?.title, "Check the build");
  assert.equal((await hivePatchTask(id, { title: "Check the size" }))?.title, "Check the size");
  assert.equal((await hivePatchTask(id, { action: "claim", agentId: "ORCH-01" }))?.agentId, "ORCH-01");
  assert.equal(await hivePatchTask("missing", { title: "x" }), null);
  assert.equal((await fetchHiveSnapshot())?.tasks[0].id, id);
  assert.equal(await hiveDeleteTask(id), true);
  assert.equal(await hiveDeleteTask(id), false);

  assert.deepEqual(await hiveSaveProjectRules("team/stage floor", "Run the tests."), { repo: "team/stage floor", rules: "Run the tests." });
  const handoff = await hivePostHandoff({ fromAgent: "ORCH-01", toAgent: "LOCAL-D", summary: "Ready", kind: "brief" });
  assert.equal(handoff?.status, "unread");
  assert.equal(await hiveAckHandoff(handoff!.id, "done"), true);
  assert.equal(await hiveAckHandoff("missing", "done"), false);
  const run = await hiveRecordCronRun({ automationId: "nightly", name: "Nightly", route: "LOCAL-D", outcome: "warn", summary: "Slow", durationMs: 40 });
  assert.deepEqual([run?.outcome, run?.durationMs], ["warn", 40]);
  const snapshot = await fetchHiveSnapshot();
  assert.equal(snapshot?.projectRules?.["team/stage floor"], "Run the tests.");
  assert.equal(snapshot?.handoffs[0].status, "done");
  assert.equal(snapshot?.cronRuns[0].id, run?.id);
  assert.ok((await fetchHiveConfigs())?.configs.length);

  assert.equal((await hiveCreateDvrSession({ id, title: "Review", startedAt: 1000 }))?.id, id);
  const event = await hiveRecordDvrEvent({
    sessionId: id, ts: 2000, kind: "tool", agentId: "ORCH-01", agentName: "Director", repo: "stage-floor", summary: "Built", tone: "ok"
  });
  assert.deepEqual((await hiveGetDvrEvents(id))?.map(item => item.id), [event?.id]);
  assert.deepEqual((await hiveListDvrSessions())?.map(item => [item.id, item.eventCount]), [[id, 1]]);
  assert.equal(await hiveDeleteDvrSession(id), true);
  assert.equal(await hiveDeleteDvrSession(id), false);
});

test("The Hive client gives nothing when the answer is an error, broken, late or not from Hive", { timeout: 60_000 }, async t => {
  // The time is up when every request has reached the server and none was answered, not after some seconds.
  const limits = new Set<() => void>();
  setGlobal(t, "window", {
    setTimeout: (run: () => void, ms: number) => {
      assert.ok(ms > 0 && ms <= 5000);
      limits.add(run);
      return run;
    },
    clearTimeout: (run: () => void) => limits.delete(run)
  });
  let unanswered = 0;
  let answer: { status: number; body: string } | null = null;
  const srv = http.createServer((req, res) => {
    req.resume();
    if (answer) res.writeHead(answer.status, { "content-type": "application/json" }).end(answer.body);
    else if (++unanswered === limits.size) {
      unanswered = 0;
      for (const run of [...limits]) run();
    }
  });
  await new Promise<void>(resolve => srv.listen(0, "127.0.0.1", resolve));
  const url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
  t.after(() => {
    setActiveHiveUrl(null);
    srv.closeAllConnections();
    srv.close();
  });
  setActiveHiveUrl(url);
  const nothing = async (label: string) => {
    assert.deepEqual(await Promise.all([
      fetchHiveSnapshot(), fetchHiveConfigs(), searchHiveFacts("x"), hivePinFact({ author: "A", text: "x" }),
      hiveSaveProjectRules("r", "x"), hiveCreateTask({ title: "x" }), hivePatchTask("x", {}),
      hivePostHandoff({ fromAgent: "A", toAgent: "B", summary: "x" }), hiveCreateDvrSession({ title: "x" }),
      hiveRecordDvrEvent({ sessionId: "x", ts: 1, kind: "turn", agentId: "A", agentName: "A", repo: "r", summary: "x", tone: "ok" }),
      hiveListDvrSessions(), hiveGetDvrEvents("x"),
      hiveRecordCronRun({ automationId: "x", name: "x", route: "x", summary: "x" })
    ]), Array(13).fill(null), label);
    assert.deepEqual(await Promise.all([
      hiveDeleteFact("x"), hiveDeleteTask("x"), hiveDeleteDvrSession("x"), hiveAckHandoff("x", "read")
    ]), Array(4).fill(false), label);
  };
  answer = { status: 500, body: "{}" };
  await nothing("error");
  answer = { status: 200, body: "<html>" };
  await nothing("broken");
  answer = null;
  await nothing("late");

  // Another program may answer with JSON of its own.
  const whole = { dbPath: "x", facts: [], tasks: [], handoffs: [], cronRuns: [] };
  for (const [label, body] of Object.entries({
    list: [], noPath: { ...whole, dbPath: 1 }, noFacts: { ...whole, facts: null }, noRuns: { ...whole, cronRuns: {} },
    fact: { ...whole, facts: [{ id: "a" }] }, task: { ...whole, tasks: [null] }
  })) {
    answer = { status: 200, body: JSON.stringify(body) };
    assert.equal(await fetchHiveSnapshot(), null, label);
  }
  answer = { status: 200, body: JSON.stringify(whole) };
  assert.deepEqual(await fetchHiveSnapshot(), whole);
});

test("The T3 Code stand-in of the browser checks ends with every connection closed", { timeout: 10_000 }, async () => {
  const server = await startT3({ name: "two", projects: [], threads: [] });
  const clients = [0, 1].map(() => new WebSocket(server.url + "?orchestrationProtocol=2"));
  await Promise.all(clients.map(client => new Promise(resolve => client.addEventListener("open", resolve))));
  const closed = Promise.all(clients.map(client => new Promise(resolve => client.addEventListener("close", resolve))));
  await server.close();
  await closed;
});

test("Live Hive updates without a token come back after a refusal", t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const sources: FakeSource[] = [];
  class FakeSource {
    static CLOSED = 2;
    readyState = 1;
    closed = false;
    onmessage?: () => void;
    onerror?: () => void;
    url: string;
    constructor(url: string) { this.url = url; sources.push(this); }
    close() { this.closed = true; }
  }
  setGlobal(t, "EventSource", undefined);
  subscribeHive(() => assert.fail("no updates"), "http://hive.example")();
  setGlobal(t, "EventSource", FakeSource);
  let updates = 0;
  const closed: boolean[] = [];
  const stop = subscribeHive(() => { updates += 1; }, "http://hive.example", refused => closed.push(refused));
  assert.equal(sources[0].url, "http://hive.example/api/hive/events");
  sources[0].onmessage?.();
  assert.equal(updates, 1);
  sources[0].onerror?.();
  t.mock.timers.tick(3000);
  assert.equal(sources.length, 1, "the browser reconnects a lost connection");
  sources[0].readyState = FakeSource.CLOSED;
  sources[0].onerror?.();
  t.mock.timers.tick(2999);
  assert.equal(sources.length, 1);
  t.mock.timers.tick(1);
  assert.equal(sources.length, 2, "a refused connection is opened again");
  assert.deepEqual(closed, [false, true]);
  sources[1].readyState = FakeSource.CLOSED;
  sources[1].onerror?.();
  stop();
  t.mock.timers.tick(3000);
  assert.equal(sources.length, 2, "not after it was stopped");
  assert.equal(sources[1].closed, true);
});

/** Ports that are taken by this test, so the launcher leaves their services alone. */
async function takenPorts(t: TestContext, count: number) {
  const servers = Array.from({ length: count }, () => net.createServer(socket => socket.destroy()));
  await Promise.all(servers.map(server => new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve))));
  t.after(() => { for (const server of servers) server.close(); });
  return servers.map(server => String((server.address() as AddressInfo).port));
}

// Nothing listens on these two, and no other program is given them by chance.
const [FREE_A, FREE_B] = ["1", "2"];

/** A folder that the launcher takes for an installed T3 Code. Its server is `script`, run by this Node.js. */
function fakeT3(t: TestContext, script: string) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "stage-floor-launch-"));
  t.after(() => fs.rmSync(root, { force: true, recursive: true, maxRetries: 10, retryDelay: 100 }));
  const dist = path.join(root, "resources", "server.asar", "apps", "server", "dist");
  fs.mkdirSync(dist, { recursive: true });
  fs.writeFileSync(path.join(dist, "bin.mjs"), script);
  if (process.platform === "win32") {
    const exe = path.join(root, "T3 Code.exe");
    try {
      fs.linkSync(process.execPath, exe);
    } catch {
      fs.copyFileSync(process.execPath, exe);
    }
  } else {
    fs.writeFileSync(path.join(root, "t3code"), `#!/bin/sh\nexec "${process.execPath}" "$@"\n`, { mode: 0o755 });
  }
  return root;
}

const launch = (t: TestContext, args: string[], env: Record<string, string>) =>
  new Promise<{ status: number | null; stdout: string; stderr: string }>((resolve, reject) => {
    const child = spawn(process.execPath, ["scripts/launch-studio.mjs", ...args], {
      cwd: path.resolve(import.meta.dirname, ".."), windowsHide: true, signal: t.signal, stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, NO_COLOR: "1", ...env }
    });
    const output = { stdout: "", stderr: "" };
    for (const name of ["stdout", "stderr"] as const) child[name].setEncoding("utf8").on("data", chunk => { output[name] += chunk; });
    child.on("error", reject);
    child.on("close", status => resolve({ status, ...output }));
  });

test("The launcher leaves services alone that already run", { timeout: 120_000 }, async t => {
  const [t3, hive, ui] = await takenPorts(t, 3);
  const env = { T3CODE_PORT: t3, STAGEFLOOR_HIVE_PORT: hive, STAGEFLOOR_UI_PORT: ui };
  const [local, lan] = await Promise.all([launch(t, [], env), launch(t, ["--", "--lan"], env)]);
  assert.deepEqual([local.status, local.stderr], [0, ""]);
  assert.equal(local.stdout, [
    "[i] Stage Floor",
    `[i] Port ${t3} is in use. Skipping T3 Code startup.`,
    `[i] Port ${hive} is in use. Skipping Hive startup.`,
    `[!] Port ${ui} is in use. Check http://127.0.0.1:${ui}/ or set STAGEFLOOR_UI_PORT.`, ""
  ].join("\n"));
  assert.equal(lan.status, 0);
  assert.equal(lan.stderr, "[!] Network access is on. Only use this on a trusted network.\n");
});

test("The launcher starts T3 Code on this computer only and carries on without it", { timeout: 120_000 }, async t => {
  const [hive, ui] = await takenPorts(t, 2);
  const root = fakeT3(t, "import fs from 'node:fs'; fs.writeFileSync(process.env.STAGE_ARGS, JSON.stringify(process.argv.slice(2))); process.exit(3);");
  const run = async (args: string[]) => {
    const file = path.join(root, `args${args.length}.json`);
    const result = await launch(t, args, {
      T3CODE_INSTALL_DIR: root, STAGE_ARGS: file, T3CODE_PORT: FREE_A, STAGEFLOOR_HIVE_PORT: hive, STAGEFLOOR_UI_PORT: ui
    });
    return { ...result, args: JSON.parse(fs.readFileSync(file, "utf8")) };
  };
  const [local, lan] = await Promise.all([run([]), run(["--lan"])]);
  assert.deepEqual(local.args, ["--port", FREE_A, "--no-browser", "--host", "127.0.0.1"]);
  assert.deepEqual(lan.args, ["--port", FREE_A, "--no-browser", "--lan"]);
  assert.match(local.stdout, new RegExp(`^\\[i\\] Starting T3 Code on port ${FREE_A}$`, "m"));
  assert.match(local.stderr, /^\[!\] T3 Code stopped unexpectedly\.$/m);
  assert.deepEqual([local.status, lan.status], [0, 0], "the studio works without T3 Code");
});

test("The launcher stops what it started when Hive cannot start", { timeout: 120_000 }, async t => {
  const [ui] = await takenPorts(t, 1);
  const root = fakeT3(t, "import fs from 'node:fs'; setTimeout(() => fs.writeFileSync(process.env.STAGE_LEFT, ''), 20_000);");
  const left = path.join(root, "left-running");
  const db = path.join(root, "hive.db");
  // Hive refuses an address on the network without a token, before it opens its database or a port.
  const result = await launch(t, [], {
    T3CODE_INSTALL_DIR: root, STAGE_LEFT: left, STAGEFLOOR_HIVE_DB: db, STAGEFLOOR_HIVE_HOST: "0.0.0.0", STAGEFLOOR_HIVE_TOKEN: "",
    T3CODE_PORT: FREE_A, STAGEFLOOR_HIVE_PORT: FREE_B, STAGEFLOOR_UI_PORT: ui
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /^\[x\] Hive stopped unexpectedly\.$/m);
  assert.doesNotMatch(result.stderr, /T3 Code/);
  assert.equal(fs.existsSync(left), false, "T3 Code was stopped");
  assert.equal(fs.existsSync(db), false);
});
