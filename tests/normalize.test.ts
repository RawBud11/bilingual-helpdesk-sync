// Different helpdesk payload shapes map to one Ticket; bad payloads get a
// clear list of what's missing.
import { expect, test } from "vitest";
import { normalize } from "../src/normalize.ts";

test("our own template (README) maps one to one", () => {
  const r = normalize({
    event: "created", ticket_id: "PT-1001", updated_at: "2026-11-23T14:00:00Z", created_at: "2026-11-23T14:00:00Z",
    subject: "Hola", description: "Cuerpo", category: "fees", priority: "high", status: "new",
    customer_id: "CUS-0001", channel: "email",
  });
  expect(r.ok && r.ticket).toMatchObject({ ticketId: "PT-1001", event: "created", subject: "Hola", body: "Cuerpo", priority: "high" });
});

test("Zendesk-style: wrapped in ticket, numeric id, event outside", () => {
  const r = normalize({
    event: "zen:event-type:ticket.updated",
    ticket: { id: 35436, title: "Help", body: "text", priority: "urgent", updated_at: "2026-11-23T14:00:00Z", requester_id: 99 },
  });
  expect(r.ok && r.ticket).toMatchObject({ ticketId: "35436", event: "updated", subject: "Help", body: "text", customerId: "99" });
});

test("Freshdesk-style: freshdesk_webhook wrapper and ticket_ prefixes", () => {
  const r = normalize({
    freshdesk_webhook: {
      ticket_id: 12, ticket_subject: "Transfer", ticket_description: "pending", ticket_priority: "Medium",
      ticket_status: "Open", ticket_updated_at: "2026-11-23T14:00:00Z",
    },
    event: "Ticket Created",
  });
  expect(r.ok && r.ticket).toMatchObject({ ticketId: "12", event: "created", subject: "Transfer", priority: "Medium", status: "Open" });
});

test("Spanish event names work", () => {
  const r = normalize({ event: "actualizado", ticket_id: "PT-1", updated_at: "x" });
  expect(r.ok && r.ticket.event).toBe("updated");
});

test.each([
  [[], ["body must be a JSON object"]],
  ["text", ["body must be a JSON object"]],
  [{}, ["ticket_id", "event (created or updated)", "updated_at"]],
  [{ ticket_id: "PT 1; DROP", event: "created", updated_at: "x" }, ["ticket_id (letters, digits, - _ . only)"]],
  [{ ticket_id: "PT-1", event: "deleted", updated_at: "x" }, ["event (created or updated)"]],
  [{ ticket_id: { nested: 1 }, event: "created", updated_at: "x" }, ["ticket_id"]],
])("bad payload %j -> %j", (payload, problems) => {
  expect(normalize(payload)).toEqual({ ok: false, problems });
});
