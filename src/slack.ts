// Build the Slack message for one ticket and send it to an incoming webhook.
//
// What goes to Slack: ticket ID, category, priority, the customer's language,
// the MASKED subject (cut to 120 characters), a link to the ticket and a fixed
// team reminder. What never goes: the ticket body, the customer's contact
// details. Agents open the ticket in the helpdesk to read the full text.
import { SUBJECT_MAX_CHARS, type Language, type OutputLang } from "./config.ts";
import type { Classification } from "./classify.ts";
import { postWithRetry, type RetryOptions, type SendResult } from "./http.ts";
import { safeSubject } from "./mask.ts";
import type { Ticket } from "./normalize.ts";
import { t } from "./strings.ts";

export type SlackMessage = { text: string };

// Slack reads <...> as links or mentions and &...; as entities, so a subject
// like "<!channel> help" would ping the whole channel. Escaping stops that.
export function escapeSlack(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export function ticketLink(template: string, ticketId: string): string {
  return template ? template.replace("{id}", encodeURIComponent(ticketId)) : "";
}

export function buildSlackMessage(
  ticket: Ticket, result: Classification, language: Language, lang: OutputLang, urlTemplate: string,
): SlackMessage {
  const urgent = result.priority === "urgent";
  const priority = urgent ? t(lang, "slack.urgent_tag") : t(lang, "priority." + result.priority);
  const lines = [
    "*" + t(lang, "slack.title", {
      priority, id: ticket.ticketId, category: t(lang, "category." + result.category),
    }) + "*",
  ];
  if (result.priority !== result.helpdeskPriority) {
    lines.push(t(lang, "slack.raised", {
      from: t(lang, "priority." + result.helpdeskPriority), to: t(lang, "priority." + result.priority),
    }));
  }
  if (result.urgentRule) {
    lines.push(t(lang, "slack.why_urgent", { reason: t(lang, "urgent_reason." + result.urgentRule) }));
  }
  lines.push(t(lang, "slack.lang." + language));
  const subject = safeSubject(ticket.subject, SUBJECT_MAX_CHARS);
  if (subject) lines.push(t(lang, "slack.subject", { subject: escapeSlack(subject) }));
  const link = ticketLink(urlTemplate, ticket.ticketId);
  if (link) lines.push(t(lang, "slack.link", { url: link }));
  if (urgent) lines.push(t(lang, "slack.reminder", { text: t(lang, "reminder.urgent") }));
  lines.push(t(lang, "slack.reminder", { text: t(lang, "reminder." + result.category) }));
  // Filed as "Fees" but the text says the card was stolen: the team also
  // needs the stolen-card reminder.
  if (result.urgentCategory && result.urgentCategory !== result.category) {
    lines.push(t(lang, "slack.reminder", { text: t(lang, "reminder." + result.urgentCategory) }));
  }
  return { text: lines.join("\n") };
}

// Slack answers 200 "ok" on success, 429 with Retry-After when rate limited,
// 400/403/404 for a bad payload or a revoked webhook (no retry).
export function sendSlack(url: string, message: SlackMessage, options: RetryOptions = {}): Promise<SendResult> {
  return postWithRetry(url, message, options);
}
