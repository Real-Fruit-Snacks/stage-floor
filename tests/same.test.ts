import test from "node:test";
import assert from "node:assert/strict";
import { sameContents, sameFields } from "../src/app/same.ts";
import { fieldsOf, shownFact, shownFacts, unchanged } from "../src/app/still.ts";

test("things are the same only when every field is", () => {
  const agent: Record<string, unknown> = { id: "a", seatX: 1, seatY: 2, exitX: 3, exitY: 4, exitPath: undefined };
  assert(sameFields(agent, { ...agent }));
  assert(sameContents([agent], [{ ...agent }]));
  for (const key of Object.keys(agent)) {
    assert(!sameFields(agent, { ...agent, [key]: "other" }), key);
    assert(!sameContents([agent], [{ ...agent, [key]: "other" }]), key);
  }
  assert(!sameContents([agent], []));
  // As many fields, but not the same ones.
  assert(!sameFields<object>({ id: "a", hostId: undefined }, { id: "a", pinnedAt: "now" }));
  assert(!sameFields<object>({ id: "a", hostId: undefined }, { id: "a", pinnedAt: undefined }));
  // Every object has a constructor, but not as a field of its own.
  assert(!sameFields<object>({ constructor: Object }, { id: "a" }));
});

test("a menu compares only what it names", () => {
  type Item = { name?: string; repo?: string | null; state?: string; on?: boolean };
  const same = <T extends object>(now: T | undefined, before: T | undefined, fields: Array<keyof T>) =>
    unchanged(fieldsOf(now, ...fields), fieldsOf(before, ...fields));
  const then: Item = { name: "First", repo: "main", state: "idle" };
  assert(same<Item>({ ...then, state: "typing" }, then, ["name", "repo"]));
  assert(!same<Item>({ ...then, name: "Other" }, then, ["name", "repo"]));
  assert(same<Item>({ name: "", repo: null, on: false }, {}, ["name", "repo", "on"]));
  assert(!same<Item>(undefined, then, []));
  assert(!same<Item>(then, undefined, []));
  assert(same<Item>(undefined, undefined, ["name"]));
  assert(!unchanged(["one"], ["one", "two"]));
});

test("a found fact shows its newest text", () => {
  const fact = (id: string, text: string) => ({ id, text, author: "OPERATOR", timestamp: "10:00" });
  const facts = [fact("f-2", "corrected"), fact("f-3", "not found")];
  const foundFacts = [fact("f-1", "old"), fact("f-2", "before")];
  const factVersions = new Map();
  assert.deepEqual(shownFacts({ facts, foundFacts, factVersions }).map(({ text }) => text), ["old", "corrected"]);
  assert.equal(shownFacts({ facts, foundFacts: null, factVersions }), facts);
  assert.equal(shownFact({ facts, foundFacts, factVersions }, "f-2")?.text, "corrected");
  assert.equal(shownFact({ facts, foundFacts, factVersions }, "f-3"), undefined);
});

test("the version of a fact that Hive changed last is shown, also when it has left the list", () => {
  const fact = (text: string, updatedAt?: number) => ({ id: "f-1", text, author: "OPERATOR", timestamp: "10:00", updatedAt });
  const shown = (known: ReturnType<typeof fact>, found: ReturnType<typeof fact>) =>
    shownFact({ facts: [], foundFacts: [found], factVersions: new Map([["f-1", known]]) }, "f-1")?.text;
  assert.equal(shown(fact("corrected", 2), fact("before", 1)), "corrected");
  assert.equal(shown(fact("before", 1), fact("corrected", 2)), "corrected");
});
