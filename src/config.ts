// Settings in one place: categories, priority floors, who needs a human, and
// the environment variables that switch between demo mode and real mode.
// Puentara is a fictional company used for this demo.
import { t } from "./strings.ts";

export const CATEGORIES = [
  "account_access",
  "identity_verification",
  "card_lost_stolen",
  "transfer_failed_pending",
  "charge_dispute",
  "fees",
  "tax_forms",
  "app_bug",
  "general_question",
] as const;
export type Category = (typeof CATEGORIES)[number];

export const PRIORITIES = ["low", "normal", "high", "urgent"] as const; // lowest to highest
export type Priority = (typeof PRIORITIES)[number];

export const LANGUAGES = ["en", "es", "mixed", "other"] as const;
export type Language = (typeof LANGUAGES)[number];

export type OutputLang = "en" | "es";

// Copied from bilingual-sla-tracker (src/config.js, CATEGORY_PRIORITY_FLOOR).
// Minimum priority per category. The helpdesk can raise a priority, never set
// it below this: a dispute marked "low" is still treated as high.
export const CATEGORY_PRIORITY_FLOOR: Partial<Record<Category, Priority>> = {
  card_lost_stolen: "urgent",
  charge_dispute: "high",
  account_access: "high",
  identity_verification: "high",
  transfer_failed_pending: "high",
};

// From the ROUTING table in bilingual-ticket-triage (config.py, needs_human
// column): anything about money, fraud, disputes or account access goes to a
// person. Urgent tickets always need a human, whatever the category.
export const NEEDS_HUMAN: Record<Category, boolean> = {
  card_lost_stolen: true,
  charge_dispute: true,
  account_access: true,
  identity_verification: true,
  transfer_failed_pending: true,
  fees: true,
  tax_forms: true,
  app_bug: false,
  general_question: false,
};

// Webhook limits.
export const MAX_BODY_BYTES = 256 * 1024;
export const MAX_AGE_MS = 5 * 60 * 1000;    // signature older than 5 minutes: stale
export const MAX_FUTURE_MS = 60 * 1000;     // more than 1 minute ahead: clock problem or forgery
export const SUBJECT_MAX_CHARS = 120;
export const DEDUPE_MAX_KEYS = 5000;

// Used only in demo mode, where every request stays on 127.0.0.1.
export const DEMO_WEBHOOK_SECRET = "demo-secret-not-for-production";
export const DEMO_SHEETS_SECRET = "demo-sheets-secret";
export const DEMO_TICKET_URL_TEMPLATE = "https://puentara-demo.example/tickets/{id}";

export type Config = {
  mode: "demo" | "real";
  auth: "hmac" | "token";
  webhookSecret: string;
  slackUrl: string;
  slackMinPriority: Priority;
  sheetsUrl: string;
  sheetsSecret: string;
  ticketUrlTemplate: string;
  lang: OutputLang;
  host: string;
  port: number;
  stateDir: string;
  outputDir: string;
};

export class ConfigError extends Error {}

const REAL_MODE_VARS = ["WEBHOOK_SECRET", "SLACK_WEBHOOK_URL", "SHEETS_WEBAPP_URL", "SHEETS_SHARED_SECRET"];

// Build the config from environment variables. Demo mode when neither the
// Slack nor the Sheets URL is set. Real mode needs all four REAL_MODE_VARS:
// there is no "accept unsigned webhooks" setting on purpose.
export function loadConfig(env: Record<string, string | undefined>): Config {
  const get = (name: string) => (env[name] || "").trim();
  const lang: OutputLang = get("OUTPUT_LANGUAGE").toLowerCase() === "es" ? "es" : "en";
  const minPriority = get("SLACK_MIN_PRIORITY").toLowerCase() || "high";
  if (!(PRIORITIES as readonly string[]).includes(minPriority)) {
    throw new ConfigError(t(lang, "config.min_priority", { allowed: PRIORITIES.join(", "), value: minPriority }));
  }
  const auth = get("WEBHOOK_AUTH").toLowerCase() || "hmac";
  if (auth !== "hmac" && auth !== "token") {
    throw new ConfigError(t(lang, "config.auth", { value: auth }));
  }
  const port = Number(get("PORT") || "8787");
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new ConfigError(t(lang, "config.port", { value: get("PORT") }));
  }
  const base = {
    auth: auth as Config["auth"],
    slackMinPriority: minPriority as Priority,
    lang,
    host: get("HOST") || "127.0.0.1",
    port,
    stateDir: get("STATE_DIR") || "data/state",
    outputDir: get("OUTPUT_DIR") || "output",
  };

  const demo = !get("SLACK_WEBHOOK_URL") && !get("SHEETS_WEBAPP_URL");
  if (demo) {
    // Demo mode: the server fills in the mock URLs once the mocks are listening.
    return {
      ...base, mode: "demo", webhookSecret: DEMO_WEBHOOK_SECRET, slackUrl: "", sheetsUrl: "",
      sheetsSecret: DEMO_SHEETS_SECRET, ticketUrlTemplate: get("HELPDESK_TICKET_URL_TEMPLATE") || DEMO_TICKET_URL_TEMPLATE,
    };
  }

  const missing = REAL_MODE_VARS.filter((name) => !get(name));
  if (missing.length) {
    throw new ConfigError(t(lang, "config.missing", { names: missing.join(", ") }));
  }
  if (get("WEBHOOK_SECRET").length < 16) {
    throw new ConfigError(t(lang, "config.secret_short"));
  }
  for (const name of ["SLACK_WEBHOOK_URL", "SHEETS_WEBAPP_URL"]) {
    if (!/^https:\/\//.test(get(name))) {
      throw new ConfigError(t(lang, "config.https", { name }));
    }
  }
  return {
    ...base, mode: "real", webhookSecret: get("WEBHOOK_SECRET"), slackUrl: get("SLACK_WEBHOOK_URL"),
    sheetsUrl: get("SHEETS_WEBAPP_URL"), sheetsSecret: get("SHEETS_SHARED_SECRET"),
    ticketUrlTemplate: get("HELPDESK_TICKET_URL_TEMPLATE"),
  };
}

// "high" >= "normal" -> true.
export function priorityAtLeast(p: Priority, min: Priority): boolean {
  return PRIORITIES.indexOf(p) >= PRIORITIES.indexOf(min);
}

export function higherPriority(a: Priority, b: Priority | undefined): Priority {
  if (!b) return a;
  return PRIORITIES.indexOf(a) >= PRIORITIES.indexOf(b) ? a : b;
}
