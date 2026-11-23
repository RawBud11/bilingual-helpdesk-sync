// Build the Sheet row for one ticket and send it to the Apps Script web app
// (apps-script/Code.gs), which inserts or updates the row by ticket ID.
//
// Protocol (same in Code.gs and the demo mock):
//   POST {"secret": "...", "headers": {key: header text}, "row": {key: value}}
//   -> {"ok": true, "action": "inserted" | "updated" | "skipped_older"}
//   -> {"ok": false, "error": "unauthorized" | "busy" | "bad_request" | "not_configured"}
// Apps Script web apps can't read request headers, so the secret travels in
// the JSON body. They also always answer HTTP 200, so errors are in the body.
import { SUBJECT_MAX_CHARS, type Language, type OutputLang } from "./config.ts";
import type { Classification } from "./classify.ts";
import { postWithRetry, type BodyCheck, type RetryOptions, type SendResult } from "./http.ts";
import { safeSubject } from "./mask.ts";
import type { Ticket } from "./normalize.ts";
import { ticketLink } from "./slack.ts";
import { t } from "./strings.ts";

export const SHEET_COLUMNS = [
  "ticket_id", "updated_at", "created_at", "status", "customer_id", "channel", "language",
  "category", "priority", "needs_human", "subject", "link", "last_event", "synced_at",
] as const;
export type SheetColumn = (typeof SHEET_COLUMNS)[number];

export type SheetPayload = {
  secret: string;
  headers: Record<SheetColumn, string>;
  row: Record<SheetColumn, string>;
};

export function sheetHeaders(lang: OutputLang): Record<SheetColumn, string> {
  return Object.fromEntries(SHEET_COLUMNS.map((key) => [key, t(lang, "header." + key)])) as Record<SheetColumn, string>;
}

export function buildSheetRow(
  ticket: Ticket, result: Classification, language: Language, lang: OutputLang,
  urlTemplate: string, syncedAt: string,
): Record<SheetColumn, string> {
  return {
    ticket_id: ticket.ticketId,
    updated_at: ticket.updatedAt,
    created_at: ticket.createdAt,
    status: ticket.status,
    customer_id: ticket.customerId,
    channel: ticket.channel,
    language: t(lang, "language." + language),
    category: t(lang, "category." + result.category),
    priority: t(lang, "priority." + result.priority),
    needs_human: t(lang, result.needsHuman ? "value.yes" : "value.no"),
    subject: safeSubject(ticket.subject, SUBJECT_MAX_CHARS),
    link: ticketLink(urlTemplate, ticket.ticketId),
    last_event: t(lang, "event." + ticket.event),
    synced_at: syncedAt,
  };
}

// Read Code.gs's JSON answer. A 200 that isn't JSON is usually Google's
// sign-in page: the web app isn't deployed with access "Anyone".
export const checkSheetsBody: BodyCheck = (text) => {
  let answer: { ok?: unknown; error?: unknown };
  try {
    answer = JSON.parse(text);
  } catch {
    return { error: "answer is not JSON (check the web app access is set to Anyone)" };
  }
  if (answer && answer.ok === true) return "ok";
  if (answer && answer.error === "busy") return "retry";
  return { error: String((answer && answer.error) || "unknown error") };
};

export function sendSheetRow(url: string, payload: SheetPayload, options: RetryOptions = {}): Promise<SendResult> {
  return postWithRetry(url, payload, { ...options, checkBody: checkSheetsBody });
}
