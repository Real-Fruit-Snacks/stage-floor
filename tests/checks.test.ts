// The browser checks themselves: one that never ends fails in time and leaves nothing open.
import test from "node:test";
import assert from "node:assert/strict";
import { liveChecks } from "./live.mjs";
import { runChecks } from "./page.mjs";

const servers = () => process.getActiveResourcesInfo().filter((name) => name === "TCPServerWrap").length;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

test("a check that never ends fails in time, and its server is closed", { timeout: 20_000 }, async () => {
  let listening = 0;
  const browser = {
    newContext() {
      listening = servers();
      return new Promise(() => {});
    }
  };
  await assert.rejects(runChecks(liveChecks(browser).slice(0, 1), { seconds: 1 }), /A check took more than 1 seconds/);
  await sleep(50);
  assert.deepEqual([listening, servers()], [1, 0]);
});

test("what a late check opens afterwards is closed at once", async () => {
  const closed: string[] = [];
  let open = () => {};
  const late = async (keep: (close: () => void) => Promise<void>) => {
    await keep(() => { closed.push("before"); });
    await new Promise<void>((resolve) => { open = resolve; });
    await keep(() => { closed.push("after"); });
  };
  await assert.rejects(runChecks([late], { seconds: 0.05 }), /took more than/);
  assert.deepEqual(closed, ["before"]);
  open();
  await sleep(0);
  assert.deepEqual(closed, ["before", "after"]);
});

test("several checks that fail are all reported", async () => {
  const fail = (name: string) => () => Promise.reject(new Error(name));
  await assert.rejects(runChecks([fail("one"), fail("two")], { workers: 2 }), (error: AggregateError) => {
    assert.deepEqual(error.errors.map(({ message }) => message), ["one", "two"]);
    return true;
  });
});
