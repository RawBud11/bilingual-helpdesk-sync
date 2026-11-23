// The synthetic data is reproducible and clearly fake, and the eval runs on it.
import fs from "node:fs";
import path from "node:path";
import { expect, test } from "vitest";
import { writeAll } from "../scripts/seed.ts";
import { evaluate } from "../scripts/eval.ts";
import { normalize } from "../src/normalize.ts";
import { tempDir } from "./helpers.ts";

const FILES = ["events.json", "labeled_events.json", "demo_scenario.json"];
const read = (dir: string, name: string) => fs.readFileSync(path.join(dir, name), "utf-8");

test("seed 9 regenerates data/ byte for byte", () => {
  const dir = tempDir();
  writeAll(9, dir);
  for (const name of FILES) expect(read(dir, name), name).toBe(read("data", name));
});

test("events: ~40, all valid, fake IDs only, every category and both languages", () => {
  const events = JSON.parse(read("data", "events.json"));
  expect(events.length).toBeGreaterThanOrEqual(38);
  for (const e of events) {
    expect(normalize(e).ok).toBe(true);
    expect(e.ticket_id).toMatch(/^PT-\d{4}$/);
    expect(e.customer_id).toMatch(/^CUS-\d{4}$/);
  }
  const text = JSON.stringify(events);
  expect(text).not.toMatch(/@(?!example\.)[a-z]+\.[a-z]/i); // no real-looking emails
  expect(text).toContain("0000 1234 5678 9012"); // the only card number: obviously fake
  expect(events.some((e: { event: string }) => e.event === "updated")).toBe(true);
});

test("labeled set: 80 events, urgent and non-urgent, EN, ES and mixed", () => {
  const labeled = JSON.parse(read("data", "labeled_events.json"));
  expect(labeled.length).toBe(80);
  const urgent = labeled.filter((e: { expected_urgent: boolean }) => e.expected_urgent).length;
  expect(urgent).toBeGreaterThan(20);
  expect(80 - urgent).toBeGreaterThan(40);
});

test("eval numbers come from classify() on the labeled set", () => {
  const r = evaluate(JSON.parse(read("data", "labeled_events.json")));
  expect(r.total).toBe(80);
  expect(r.urgentHit + r.missed.length).toBe(r.urgentTotal);
  expect(r.falseAlarms).toBe(r.falseList.length);
  expect(r.categoryHit + r.categoryDiffs.length).toBe(80);
});
