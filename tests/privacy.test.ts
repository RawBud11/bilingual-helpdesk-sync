// The ticket body never leaves the server: not to Slack, not to the Sheet,
// not to the console, not to failed.jsonl or the state file. Logs carry only
// the ticket ID, the event and the decision (never the subject either).
import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { startRig, ticketEvent, type Rig } from "./helpers.ts";

const BODY_MARKER = "BODYMARKER-7f3a9c";
const SUBJECT_MARKER = "SUBJECTMARKER-51d2";

let rig: Rig;
let consoleText = "";
beforeAll(async () => {
  // Log to the real console (like npm run serve) and capture everything.
  const capture = (...args: unknown[]) => { consoleText += args.join(" ") + "\n"; };
  for (const method of ["log", "info", "warn", "error"] as const) vi.spyOn(console, method).mockImplementation(capture);
  rig = await startRig({ log: (line) => console.log(line) });
  rig.sinks.failNextPosts([500, 500, 500, 500]); // first Slack post fails for good -> failed.jsonl
  const cases: Record<string, string>[] = [
    { subject: `My card was stolen ${SUBJECT_MARKER}`, description: `${BODY_MARKER} card 0000 1234 5678 9012` },
    { subject: `Pregunta ${SUBJECT_MARKER}`, description: `${BODY_MARKER} ¿cuánto cuesta?`, category: "fees" },
    { subject: `Dispute ${SUBJECT_MARKER}`, description: BODY_MARKER, category: "charge_dispute", priority: "low" },
  ];
  for (const fields of cases) await rig.send(ticketEvent(fields));
  await rig.send(ticketEvent({ subject: SUBJECT_MARKER, description: BODY_MARKER }), "tampered");
  await rig.send({ subject: SUBJECT_MARKER, description: BODY_MARKER }); // 400, no ticket_id
});
afterAll(async () => {
  await rig.close();
  vi.restoreAllMocks();
});

test("the scenario really ran (so the checks below mean something)", () => {
  expect(rig.pipeline.stats).toMatchObject({ accepted: 3, rejected: 2, failed: 1, slackPosts: 1 });
  expect(consoleText).toMatch(/FAILED slack/);
});

test("Slack payloads never contain the body", () => {
  const slack = rig.sinks.messages.map((m) => m.text).join("\n");
  expect(slack).toContain(SUBJECT_MARKER); // the (masked) subject is allowed
  expect(slack).not.toContain(BODY_MARKER);
  expect(fs.readFileSync(rig.sinks.slackFile, "utf-8")).not.toContain(BODY_MARKER);
});

test("Sheet payloads never contain the body", () => {
  expect(JSON.stringify(rig.sinks.sheet.values())).not.toContain(BODY_MARKER);
  expect(fs.readFileSync(rig.sinks.sheetFile, "utf-8")).not.toContain(BODY_MARKER);
});

test("console logs have neither the body nor the subject", () => {
  expect(consoleText.length).toBeGreaterThan(0);
  expect(consoleText).not.toContain(BODY_MARKER);
  expect(consoleText).not.toContain(SUBJECT_MARKER);
  expect(consoleText).not.toMatch(/My card was|Pregunta|cuánto|0000/);
});

test("each log line is ticket ID + event + decision, or a reject reason", () => {
  for (const line of consoleText.trim().split("\n")) {
    expect(line).toMatch(/^(PT-\d+ {2}(created|updated) {2}|rejected {2})/);
  }
});

test("failed.jsonl and the state file hold no customer text", () => {
  const failed = fs.readFileSync(path.join(rig.outputDir, "failed.jsonl"), "utf-8");
  const state = fs.readFileSync(path.join(rig.config.stateDir, "seen.json"), "utf-8");
  for (const text of [failed, state]) {
    expect(text).not.toContain(BODY_MARKER);
    expect(text).not.toContain(SUBJECT_MARKER);
  }
});
