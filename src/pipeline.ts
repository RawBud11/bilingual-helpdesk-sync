// The path of one webhook, start to finish:
//
//   accept():  verify signature -> parse JSON -> normalize -> duplicate? -> 202
//   (queue)    one event at a time, in the background:
//   process(): classify -> Slack (if urgent or high enough) -> Sheet -> log
//                          anything still failing after retries -> failed.jsonl
//
// Why answer 202 before Slack and Sheets: helpdesks wait only a few seconds
// for an answer and retry if they don't get one. A slow Slack would cause
// redeliveries. The idempotency key is saved before the 202, so a redelivery
// is ignored even while the first copy is still being processed.
// Limit: the queue lives in memory. An event accepted but not yet processed is
// lost if the process crashes; failed.jsonl lists what failed after retries.
import fs from "node:fs";
import path from "node:path";
import { priorityAtLeast, type Config, type Language, type Priority } from "./config.ts";
import { classify, type Classification } from "./classify.ts";
import { eventKey, type StateStore } from "./dedupe.ts";
import type { FetchFn, SleepFn, Wait } from "./http.ts";
import { detectLanguage } from "./language.ts";
import { normalize, type Ticket } from "./normalize.ts";
import { buildSheetRow, sendSheetRow, sheetHeaders } from "./sheets.ts";
import { buildSlackMessage, sendSlack } from "./slack.ts";
import { t } from "./strings.ts";
import { verifyRequest } from "./verify.ts";

export type Reply = { status: number; body: Record<string, unknown> };

export type Processed = {
  ticketId: string;
  event: Ticket["event"];
  result: Classification;
  language: Language;
  slack: "posted" | "already" | "below_min" | "failed";
  slackWaits: Wait[];
  sheet: "inserted" | "updated" | "skipped_older" | "failed";
};

export type Stats = {
  received: number; accepted: number; rejected: number; duplicates: number;
  slackPosts: number; sheetInserted: number; sheetUpdated: number; failed: number;
};

export type PipelineDeps = {
  config: Config;
  store: StateStore;
  log: (line: string) => void;
  fetchFn?: FetchFn;
  sleep?: SleepFn;
  now?: () => number;
  onProcessed?: (rec: Processed) => void;
};

export function createPipeline(deps: PipelineDeps) {
  const { config, store, log } = deps;
  const lang = config.lang;
  const now = deps.now || Date.now;
  const retry = { fetchFn: deps.fetchFn, sleep: deps.sleep };
  const failedPath = path.join(config.outputDir, "failed.jsonl");
  const stats: Stats = {
    received: 0, accepted: 0, rejected: 0, duplicates: 0,
    slackPosts: 0, sheetInserted: 0, sheetUpdated: 0, failed: 0,
  };
  let tail: Promise<void> = Promise.resolve();

  function reject(status: number, reason: string): Reply {
    stats.rejected++;
    log(`${t(lang, "log.rejected")}  ${reason} -> ${status}`);
    return { status, body: { error: reason } };
  }

  // Only IDs and reasons go in failed.jsonl: no subject, no body, no secrets.
  function recordFailure(ticket: Ticket, target: string, reason: string, attempts: number): void {
    stats.failed++;
    fs.mkdirSync(config.outputDir, { recursive: true });
    const entry = {
      at: new Date(now()).toISOString(), ticket_id: ticket.ticketId, event: ticket.event,
      updated_at: ticket.updatedAt, target, reason, attempts,
    };
    fs.appendFileSync(failedPath, JSON.stringify(entry) + "\n", { encoding: "utf-8" });
    log(`${ticket.ticketId}  ${t(lang, "event." + ticket.event)}  ` +
      t(lang, "log.failed", { target, reason, path: failedPath.replace(/\\/g, "/") }));
  }

  function accept(rawBody: Buffer, headers: Record<string, string | string[] | undefined>): Reply {
    stats.received++;
    const check = verifyRequest(config.auth, rawBody, headers, config.webhookSecret, now());
    if (!check.ok) return reject(401, t(lang, "reject." + check.reason));
    let payload: unknown;
    try {
      payload = JSON.parse(rawBody.toString("utf-8"));
    } catch {
      return reject(400, t(lang, "reject.bad_json"));
    }
    const normalized = normalize(payload);
    if (!normalized.ok) return reject(400, t(lang, "reject.bad_payload", { fields: normalized.problems.join(", ") }));
    const ticket = normalized.ticket;
    const key = eventKey(ticket.ticketId, ticket.event, ticket.updatedAt);
    if (store.hasEvent(key)) {
      stats.duplicates++;
      log(`${ticket.ticketId}  ${t(lang, "event." + ticket.event)}  ${t(lang, "log.duplicate")}`);
      return { status: 200, body: { status: "duplicate" } };
    }
    store.addEvent(key);
    stats.accepted++;
    tail = tail.then(() => processTicket(ticket)).catch(() => {
      // processTicket handles its own errors; this only keeps the queue alive.
    });
    return { status: 202, body: { status: "accepted" } };
  }

  async function processTicket(ticket: Ticket): Promise<void> {
    let rec: Processed;
    try {
      rec = await deliver(ticket);
    } catch (err) {
      // A bug must not stop the queue or print customer text in a stack
      // trace, so only the error code is kept (for example EPERM).
      recordFailure(ticket, "pipeline", "internal error " + errorCode(err), 0);
      return;
    }
    const targets = [rec.slack === "posted" ? t(lang, "log.to_slack") : "",
      rec.sheet === "inserted" || rec.sheet === "updated" ? t(lang, "log.to_sheet") : ""].filter(Boolean);
    const notes = [
      rec.slack === "already" ? t(lang, "log.slack_already") : "",
      rec.slack === "below_min" ? t(lang, "log.slack_below_min", { min: t(lang, "priority." + config.slackMinPriority) }) : "",
      rec.sheet === "skipped_older" ? t(lang, "log.sheet_older") : "",
      ...(rec.slack === "posted" ? rec.slackWaits : []).map((w) =>
        t(lang, "log.slack_retry", { status: w.status || "error", seconds: w.ms / 1000 })),
    ].filter(Boolean);
    log([ticket.ticketId, t(lang, "event." + ticket.event), t(lang, "log.accepted"),
      t(lang, "priority." + rec.result.priority), t(lang, "category." + rec.result.category),
      t(lang, "language." + rec.language), "-> " + (targets.join(", ") || "-"),
    ].join("  ") + (notes.length ? `  (${notes.join("; ")})` : ""));
    deps.onProcessed?.(rec);
  }

  async function deliver(ticket: Ticket): Promise<Processed> {
    const result = classify(ticket);
    const language = detectLanguage(ticket.subject + "\n" + ticket.body);
    const rec: Processed = {
      ticketId: ticket.ticketId, event: ticket.event, result, language,
      slack: "below_min", slackWaits: [], sheet: "failed",
    };

    // Slack: urgent always; others at or above SLACK_MIN_PRIORITY. Post again
    // only if the priority went up since the last post for this ticket.
    const wanted = result.priority === "urgent" || priorityAtLeast(result.priority, config.slackMinPriority);
    const before: Priority | undefined = store.slackPosted(ticket.ticketId);
    if (wanted && before && priorityAtLeast(before, result.priority)) {
      rec.slack = "already";
    } else if (wanted) {
      const message = buildSlackMessage(ticket, result, language, lang, config.ticketUrlTemplate);
      const sent = await sendSlack(config.slackUrl, message, retry);
      rec.slackWaits = sent.waits;
      if (sent.ok) {
        rec.slack = "posted";
        stats.slackPosts++;
        store.markSlackPosted(ticket.ticketId, result.priority);
      } else {
        rec.slack = "failed";
        recordFailure(ticket, "slack", sent.error, sent.attempts);
      }
    }

    // Sheet: every ticket, every event.
    const row = buildSheetRow(ticket, result, language, lang, config.ticketUrlTemplate, new Date(now()).toISOString());
    const sent = await sendSheetRow(config.sheetsUrl, { secret: config.sheetsSecret, headers: sheetHeaders(lang), row }, retry);
    if (sent.ok) {
      const action = String(JSON.parse(sent.body).action || "updated");
      rec.sheet = action === "inserted" || action === "skipped_older" ? action : "updated";
      if (rec.sheet === "inserted") stats.sheetInserted++;
      if (rec.sheet === "updated") stats.sheetUpdated++;
    } else {
      recordFailure(ticket, "sheets", sent.error, sent.attempts);
    }
    return rec;
  }

  return {
    accept,
    stats,
    // Resolves when the queue is empty, including events added while waiting.
    idle: async () => {
      for (let current = tail; ; current = tail) {
        await current;
        if (current === tail) return;
      }
    },
    // Used by the server when accept() itself fails (answered with 500).
    internalError: (err: unknown) => log(`${t(lang, "log.rejected")}  internal error ${errorCode(err)} -> 500`),
    // Used by the server for requests refused before accept() (body too large).
    rejectEarly: (status: number, reason: string): Reply => {
      stats.received++;
      return reject(status, reason);
    },
  };
}

export type Pipeline = ReturnType<typeof createPipeline>;

// "(EPERM)" from a Node error, "(TypeError)" from a bug. Never the message,
// which could quote customer text.
function errorCode(err: unknown): string {
  const e = err as { code?: unknown; name?: unknown } | null;
  return "(" + String((e && (e.code || e.name)) || "unknown") + ")";
}
