// Safe under retries: the same event three times gives one Slack post and one
// Sheet write; updates change the row; urgent posts once; state survives a restart.
import fs from "node:fs";
import path from "node:path";
import { afterEach, expect, test } from "vitest";
import { DEDUPE_MAX_KEYS } from "../src/config.ts";
import { StateStore, eventKey } from "../src/dedupe.ts";
import { startRig, tempDir, ticketEvent, type Rig } from "./helpers.ts";

let rigs: Rig[] = [];
afterEach(async () => {
  for (const r of rigs) await r.close();
  rigs = [];
});
async function rig(options = {}) {
  const r = await startRig(options);
  rigs.push(r);
  return r;
}

test("same event x3 -> 1 Slack post, 1 Sheet write, 2 duplicates", async () => {
  const r = await rig();
  const event = ticketEvent({ ticket_id: "PT-3001", subject: "Me robaron la tarjeta", priority: "low" });
  const statuses = [];
  for (let i = 0; i < 3; i++) statuses.push((await r.send(event)).status);
  expect(statuses).toEqual([202, 200, 200]);
  expect(r.sinks.messages.length).toBe(1);
  expect(r.pipeline.stats).toMatchObject({ accepted: 1, duplicates: 2, sheetInserted: 1, sheetUpdated: 0 });
  expect(r.sinks.sheet.values().length).toBe(2); // header + 1 row
  expect(r.logs.filter((l) => l.includes("duplicate (ignored)")).length).toBe(2);
});

test("an update changes the row, and an urgent ticket posts to Slack only once", async () => {
  const r = await rig();
  const created = ticketEvent({ ticket_id: "PT-3002", subject: "My card was stolen", status: "new" });
  await r.send(created);
  await r.send({ ...created, event: "updated", status: "pending", updated_at: "2026-11-23T14:10:00Z" });
  await r.send({ ...created, event: "updated", status: "solved", updated_at: "2026-11-23T14:20:00Z" });
  expect(r.sinks.messages.length).toBe(1);
  const values = r.sinks.sheet.values();
  expect(values.length).toBe(2);
  expect(values[1][values[0].indexOf("Status")]).toBe("solved");
  expect(values[1][values[0].indexOf("Last event")]).toBe("updated");
  expect(r.logs.at(-1)).toContain("Slack already posted");
});

test("a ticket raised to urgent on a later update posts once more, then never again", async () => {
  const r = await rig();
  const created = ticketEvent({ ticket_id: "PT-3003", subject: "Dispute a charge", category: "charge_dispute", priority: "high" });
  await r.send(created);
  await r.send({ ...created, event: "updated", updated_at: "2026-11-23T14:05:00Z" }); // still high
  await r.send({ ...created, event: "updated", updated_at: "2026-11-23T14:10:00Z", description: "Actually I didn't make this charge, fraud" });
  await r.send({ ...created, event: "updated", updated_at: "2026-11-23T14:15:00Z", description: "fraud, still waiting" });
  expect(r.sinks.messages.map((m) => m.text.split("\n")[0])).toEqual([
    "*High | PT-3003 | Charge dispute*",
    "*URGENT | PT-3003 | Charge dispute*",
  ]);
});

test("an older event arriving late doesn't overwrite the row", async () => {
  const r = await rig();
  const created = ticketEvent({ ticket_id: "PT-3004", subject: "Fees", category: "fees" });
  await r.send({ ...created, event: "updated", status: "solved", updated_at: "2026-11-23T15:00:00Z" });
  await r.send({ ...created, event: "updated", status: "open", updated_at: "2026-11-23T14:30:00Z" });
  const values = r.sinks.sheet.values();
  expect(values[1][values[0].indexOf("Status")]).toBe("solved");
  expect(r.logs.at(-1)).toContain("Sheet kept newer row");
});

test("the idempotency state survives a restart", async () => {
  const stateDir = tempDir();
  const event = ticketEvent({ ticket_id: "PT-3005", subject: "I lost my card" });
  const first = await rig({ stateDir });
  expect((await first.send(event)).status).toBe(202);
  await first.close();
  rigs = [];
  const second = await rig({ stateDir });
  expect((await second.send(event)).status).toBe(200); // duplicate
  await second.send({ ...event, event: "updated", updated_at: "2026-11-23T15:00:00Z" });
  expect(second.sinks.messages.length).toBe(0); // urgent was already posted before the restart
});

test("state file can't be saved -> 500 (helpdesk retries) and the retry is not a duplicate", async () => {
  const r = await rig();
  const save = r.store.save.bind(r.store);
  let failOnce = true;
  r.store.save = () => {
    if (failOnce) {
      failOnce = false;
      throw Object.assign(new Error("locked"), { code: "EPERM" });
    }
    save();
  };
  const event = ticketEvent({ ticket_id: "PT-3006", subject: "Fees", category: "fees" });
  expect((await r.send(event)).status).toBe(500);
  expect(r.logs.at(-1)).toBe("rejected  internal error (EPERM) -> 500");
  expect((await r.send(event)).status).toBe(202);
  expect(r.sinks.sheet.values().length).toBe(2);
});

test("bad payloads get 400 with what's missing", async () => {
  const r = await rig();
  const res = await r.send({ subject: "no id" });
  expect(res.status).toBe(400);
  expect(JSON.parse(res.body).error).toBe("missing fields: ticket_id, event (created or updated), updated_at");
});

test("the store keeps only the newest 5,000 event keys; a broken file is moved aside", () => {
  const file = path.join(tempDir(), "seen.json");
  const store = new StateStore(file);
  for (let i = 0; i < DEDUPE_MAX_KEYS + 5; i++) store.events.add(eventKey("PT-" + i, "created", "t"));
  store.addEvent(eventKey("PT-new", "created", "t"));
  expect(store.events.size).toBe(DEDUPE_MAX_KEYS);
  expect(store.hasEvent(eventKey("PT-0", "created", "t"))).toBe(false);
  expect(new StateStore(file).hasEvent(eventKey("PT-new", "created", "t"))).toBe(true);

  fs.writeFileSync(file, "{not json", "utf-8");
  const warn = console.warn;
  console.warn = () => {};
  try {
    expect(new StateStore(file).events.size).toBe(0);
  } finally {
    console.warn = warn;
  }
  expect(fs.readdirSync(path.dirname(file)).some((f) => f.startsWith("seen.json.broken-"))).toBe(true);
});
