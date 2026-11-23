// Slack sending with a fake fetch and a fake sleep (instant, recorded):
// 429 waits Retry-After, 5xx backs off 3 times then lands in failed.jsonl,
// 400 is not retried. Plus the message itself.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";
import { classify } from "../src/classify.ts";
import { StateStore } from "../src/dedupe.ts";
import type { FetchFn } from "../src/http.ts";
import { normalize } from "../src/normalize.ts";
import { createPipeline } from "../src/pipeline.ts";
import { buildSlackMessage, escapeSlack, sendSlack } from "../src/slack.ts";
import { sign, SIGNATURE_HEADER, TIMESTAMP_HEADER } from "../src/verify.ts";
import { SECRET, testConfig, ticketEvent } from "./helpers.ts";

type Answer = { status: number; body?: string; headers?: Record<string, string> } | "network";

// A fetch that answers from a list and records every call.
function fakeFetch(answers: Answer[]) {
  const calls: { url: string; body: string }[] = [];
  const fn: FetchFn = async (url, init) => {
    calls.push({ url, body: String(init.body) });
    const next = answers.shift() || { status: 200, body: "ok" };
    if (next === "network") throw new TypeError("fetch failed");
    return new Response(next.body ?? "", { status: next.status, headers: next.headers });
  };
  return { fn, calls };
}

function fakeSleep() {
  const waits: number[] = [];
  return { sleep: async (ms: number) => { waits.push(ms); }, waits };
}

describe("sendSlack retries", () => {
  test("429: waits the Retry-After seconds, then succeeds", async () => {
    const f = fakeFetch([{ status: 429, headers: { "retry-after": "3" } }, { status: 200, body: "ok" }]);
    const s = fakeSleep();
    const r = await sendSlack("http://127.0.0.1:9/slack", { text: "hi" }, { fetchFn: f.fn, sleep: s.sleep });
    expect(r).toMatchObject({ ok: true, attempts: 2 });
    expect(s.waits).toEqual([3000]);
    expect(r.waits).toEqual([{ status: 429, ms: 3000 }]);
  });

  test("5xx: 3 retries with backoff 0.5 s, 1 s, 2 s, then gives up", async () => {
    const f = fakeFetch([{ status: 500 }, { status: 502 }, { status: 503 }, { status: 500 }, { status: 200 }]);
    const s = fakeSleep();
    const r = await sendSlack("http://127.0.0.1:9/slack", { text: "hi" }, { fetchFn: f.fn, sleep: s.sleep });
    expect(r).toMatchObject({ ok: false, attempts: 4, status: 500, error: "HTTP 500" });
    expect(f.calls.length).toBe(4);
    expect(s.waits).toEqual([500, 1000, 2000]);
  });

  test("400 (bad payload, revoked webhook) is not retried", async () => {
    const f = fakeFetch([{ status: 400, body: "invalid_payload" }]);
    const s = fakeSleep();
    const r = await sendSlack("http://127.0.0.1:9/slack", { text: "hi" }, { fetchFn: f.fn, sleep: s.sleep });
    expect(r).toMatchObject({ ok: false, attempts: 1, error: "HTTP 400" });
    expect(s.waits).toEqual([]);
  });

  test("a network error is retried like a 5xx", async () => {
    const f = fakeFetch(["network", { status: 200, body: "ok" }]);
    const r = await sendSlack("http://127.0.0.1:9/slack", { text: "hi" }, { fetchFn: f.fn, sleep: fakeSleep().sleep });
    expect(r).toMatchObject({ ok: true, attempts: 2 });
  });

  test("a huge Retry-After is capped at 60 seconds", async () => {
    const f = fakeFetch([{ status: 429, headers: { "retry-after": "86400" } }, { status: 200 }]);
    const s = fakeSleep();
    await sendSlack("http://127.0.0.1:9/slack", { text: "hi" }, { fetchFn: f.fn, sleep: s.sleep });
    expect(s.waits).toEqual([60_000]);
  });
});

test("Slack still failing after retries: the event goes to failed.jsonl, the Sheet still syncs", async () => {
  const config = testConfig();
  const slackAnswers: Answer[] = [{ status: 500 }, { status: 500 }, { status: 500 }, { status: 500 }];
  const fetchFn: FetchFn = async (url, init) => {
    if (url === config.slackUrl) {
      const next = slackAnswers.shift() as { status: number };
      return new Response("", { status: next.status });
    }
    return new Response(JSON.stringify({ ok: true, action: "inserted" }), { status: 200 });
  };
  const logs: string[] = [];
  const pipeline = createPipeline({
    config, store: new StateStore(path.join(config.stateDir, "seen.json")), log: (l) => logs.push(l),
    fetchFn, sleep: async () => {},
  });
  const body = Buffer.from(JSON.stringify(ticketEvent({ ticket_id: "PT-7001", subject: "My card was stolen" })));
  const ts = new Date().toISOString();
  const reply = pipeline.accept(body, { [SIGNATURE_HEADER]: sign(SECRET, ts, body), [TIMESTAMP_HEADER]: ts });
  expect(reply.status).toBe(202);
  await pipeline.idle();

  const failed = fs.readFileSync(path.join(config.outputDir, "failed.jsonl"), "utf-8").trim().split("\n").map((l) => JSON.parse(l));
  expect(failed).toEqual([expect.objectContaining({ ticket_id: "PT-7001", target: "slack", reason: "HTTP 500", attempts: 4 })]);
  expect(JSON.stringify(failed)).not.toContain("stolen"); // no customer text in the failure log
  expect(pipeline.stats).toMatchObject({ slackPosts: 0, sheetInserted: 1, failed: 1 });
  expect(logs.join("\n")).toMatch(/PT-7001 .*FAILED slack \(HTTP 500\)/);
});

describe("the message", () => {
  const msg = (fields: Record<string, string>, lang: "en" | "es" = "en") => {
    const n = normalize(ticketEvent(fields));
    if (!n.ok) throw new Error("bad");
    return buildSlackMessage(n.ticket, classify(n.ticket), "es", lang, "https://puentara-demo.example/tickets/{id}").text;
  };

  test("has ID, category, priority, language line, link and reminder; never the body", () => {
    const text = msg({ ticket_id: "PT-42", subject: "Dispute", description: "BODY-MARKER", category: "charge_dispute", priority: "low" });
    expect(text.split("\n")).toEqual([
      "*High | PT-42 | Charge dispute*",
      "Priority raised from Low (helpdesk) to High.",
      "Customer writes in Spanish: assign a Spanish-speaking agent.",
      "Subject: Dispute",
      "Open the ticket: https://puentara-demo.example/tickets/PT-42",
      "Reminder: Collect the facts and explain the timeline. Don't promise an outcome.",
    ]);
    expect(text).not.toContain("BODY-MARKER");
  });

  test("Slack control sequences in a subject are escaped (no @channel pings)", () => {
    expect(escapeSlack("<!channel> & <https://evil.example|click>")).toBe("&lt;!channel&gt; &amp; &lt;https://evil.example|click&gt;");
    expect(msg({ subject: "<!here> help", category: "fees", priority: "high" })).toContain("Subject: &lt;!here&gt; help");
  });

  test("filed as Fees but the text says stolen card: both reminders, the card one too", () => {
    const text = msg({ subject: "Question about fees", description: "I think my card was stolen", category: "fees" });
    expect(text).toContain("Reminder: Link the published fee page.");
    expect(text).toContain("Reminder: Block the card first, then help with a replacement.");
    expect(msg({ subject: "My card was stolen", category: "card_lost_stolen" }).match(/Block the card first/g)?.length).toBe(1);
  });

  test("tax forms reminder in Spanish", () => {
    expect(msg({ subject: "Impuestos", category: "tax_forms", priority: "high" }, "es"))
      .toContain("Recuerda: No des asesoría fiscal. Comparte los recursos oficiales.");
  });
});
