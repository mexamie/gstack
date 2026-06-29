import { test, expect } from "bun:test";
import { canTransition, assertTransition, STAGES } from "../src/pipeline.ts";

test("forward transitions are allowed", () => {
  for (let i = 0; i < STAGES.length - 1; i++) {
    expect(canTransition(STAGES[i], STAGES[i + 1])).toBe(true);
  }
});

test("any open stage can go dead", () => {
  for (const s of STAGES) {
    if (s === "paid") continue;
    expect(canTransition(s, "dead")).toBe(true);
  }
});

test("skipping stages is illegal", () => {
  expect(canTransition("new", "outreach")).toBe(false);
  expect(canTransition("traced", "signed")).toBe(false);
  expect(() => assertTransition("new", "filed")).toThrow();
});

test("terminal stages have no exits", () => {
  expect(canTransition("paid", "dead")).toBe(false);
  expect(canTransition("dead", "new")).toBe(false);
});
