// Turn whatever JSON the helpdesk sends into one Ticket shape.
//
// Each helpdesk names fields differently (Zendesk "id", Freshdesk
// "ticket_id", someone's custom template "body" instead of "description"),
// and some wrap everything in {"ticket": {...}}. The alias table below maps
// all of them to our names, so the rest of the code sees one shape.
// Add a name to ALIASES if your helpdesk template uses another one.

export type Ticket = {
  ticketId: string;
  event: "created" | "updated";
  updatedAt: string;
  createdAt: string;
  subject: string;
  body: string;          // used to classify, in memory only; never sent or logged
  category: string;      // raw helpdesk value, checked in classify.ts
  priority: string;      // raw helpdesk value, checked in classify.ts
  status: string;
  customerId: string;
  channel: string;
};

const ALIASES: Record<keyof Ticket, string[]> = {
  ticketId: ["ticket_id", "id", "ticketId", "ticket_number"],
  event: ["event", "event_type", "eventType"],
  updatedAt: ["updated_at", "updatedAt", "ticket_updated_at", "last_updated"],
  createdAt: ["created_at", "createdAt", "ticket_created_at"],
  subject: ["subject", "title", "ticket_subject"],
  body: ["description", "body", "comment", "latest_comment", "ticket_description", "latest_public_comment"],
  category: ["category", "ticket_category", "cf_category", "custom_category"],
  priority: ["priority", "ticket_priority"],
  status: ["status", "ticket_status"],
  customerId: ["customer_id", "requester_id", "requester", "contact_id"],
  channel: ["channel", "via", "source", "ticket_source"],
};

// Wrappers some helpdesks (or templates) put around the ticket fields.
const WRAPPERS = ["ticket", "freshdesk_webhook", "data"];

// Ticket IDs go into Slack text, Sheet cells and idempotency keys, so only
// plain characters are allowed.
const TICKET_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/;

export type NormalizeResult = { ok: true; ticket: Ticket } | { ok: false; problems: string[] };

function flatten(payload: Record<string, unknown>): Record<string, unknown> {
  let fields: Record<string, unknown> = {};
  for (const name of WRAPPERS) {
    const inner = payload[name];
    if (inner && typeof inner === "object" && !Array.isArray(inner)) fields = { ...fields, ...(inner as object) };
  }
  // Top-level values win over wrapped ones ("event" usually sits outside).
  for (const [key, value] of Object.entries(payload)) {
    if (!WRAPPERS.includes(key)) fields[key] = value;
  }
  return fields;
}

// Text value of the first alias present. Numbers become text (Zendesk IDs are
// numbers); objects and arrays are ignored.
function pick(fields: Record<string, unknown>, names: string[]): string {
  for (const name of names) {
    const value = fields[name];
    if (typeof value === "string" && value.trim()) return value.trim();
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
  }
  return "";
}

// "ticket.created", "Ticket Created", "zen:event-type:ticket.created",
// "creado" -> "created". Same for updates.
function eventName(value: string): Ticket["event"] | "" {
  const v = value.toLowerCase();
  if (/creat|nuevo|creado/.test(v)) return "created";
  if (/updat|chang|actualiz/.test(v)) return "updated";
  return "";
}

export function normalize(payload: unknown): NormalizeResult {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return { ok: false, problems: ["body must be a JSON object"] };
  }
  const fields = flatten(payload as Record<string, unknown>);
  const get = (key: keyof Ticket) => pick(fields, ALIASES[key]);
  const problems: string[] = [];

  const ticketId = get("ticketId");
  if (!ticketId) problems.push("ticket_id");
  else if (!TICKET_ID_RE.test(ticketId)) problems.push("ticket_id (letters, digits, - _ . only)");
  const event = eventName(get("event"));
  if (!event) problems.push("event (created or updated)");
  const updatedAt = get("updatedAt");
  if (!updatedAt) problems.push("updated_at");
  if (problems.length) return { ok: false, problems };

  return {
    ok: true,
    ticket: {
      ticketId,
      event: event as Ticket["event"],
      updatedAt: updatedAt.slice(0, 64),
      createdAt: get("createdAt").slice(0, 64),
      subject: get("subject"),
      body: get("body"),
      category: get("category"),
      priority: get("priority"),
      status: get("status").slice(0, 40),
      customerId: get("customerId").slice(0, 64),
      channel: get("channel").slice(0, 40),
    },
  };
}
