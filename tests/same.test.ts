import test from "node:test";
import assert from "node:assert/strict";
import { sameContents, sameFields } from "../src/app/same.ts";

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
