// apps-script/Code.gs run in Node against an in-memory sheet
// (mock/fake-apps-script.ts). Upsert by ticket ID, secret check, the lock,
// English/Spanish headers and the formula guard.
// It doesn't prove Google behaves like the fake: the README's real-sheet
// check still matters.
import { expect, test } from "vitest";
import { SHEET_COLUMNS, sheetHeaders } from "../src/sheets.ts";
import { STRINGS } from "../src/strings.ts";
import { fakeAppsScript } from "../mock/fake-apps-script.ts";

const row = (fields: Record<string, string> = {}) => ({
  ticket_id: "PT-1001", updated_at: "2026-11-23T14:00:00Z", subject: "Hola", priority: "Normal", ...fields,
});
const post = (body: object) => JSON.stringify({ secret: "test-secret", headers: sheetHeaders("en"), ...body });

test("first post inserts with headers; the same ticket updates the same row", () => {
  const g = fakeAppsScript();
  expect(g.post(post({ row: row() }))).toEqual({ ok: true, action: "inserted", row: 2 });
  expect(g.post(post({ row: row({ updated_at: "2026-11-23T14:05:00Z", priority: "Urgent" }) })))
    .toEqual({ ok: true, action: "updated", row: 2 });
  expect(g.post(post({ row: row({ ticket_id: "PT-1002" }) }))).toEqual({ ok: true, action: "inserted", row: 3 });
  const values = g.values();
  expect(values.length).toBe(3);
  expect(values[0]).toEqual(SHEET_COLUMNS.map((k) => STRINGS.en["header." + k]));
  expect(values[1][values[0].indexOf("Priority")]).toBe("Urgent");
});

test("an older event never overwrites newer data", () => {
  const g = fakeAppsScript();
  g.post(post({ row: row({ updated_at: "2026-11-23T15:00:00Z", priority: "Urgent" }) }));
  expect(g.post(post({ row: row({ updated_at: "2026-11-23T14:00:00Z", priority: "Low" }) })))
    .toEqual({ ok: true, action: "skipped_older", row: 2 });
  expect(g.values()[1]).toContain("Urgent");
});

test.each([
  ["wrong secret", { secret: "nope", row: row() }, "unauthorized"],
  ["no secret", { row: row() }, "unauthorized"],
  ["no ticket id", { secret: "test-secret", row: { subject: "x" } }, "bad_request"],
])("%s -> %s, nothing written", (_name, body, error) => {
  const g = fakeAppsScript();
  expect(g.post(JSON.stringify(body))).toEqual({ ok: false, error });
  expect(g.values()).toEqual([]);
});

test("not JSON -> bad_request; SHARED_SECRET not set -> not_configured", () => {
  expect(fakeAppsScript().post("not json")).toEqual({ ok: false, error: "bad_request" });
  expect(fakeAppsScript({ secret: null }).post(post({ row: row() }))).toEqual({ ok: false, error: "not_configured" });
});

test("the lock is taken and always released; a held lock answers busy", () => {
  const g = fakeAppsScript();
  g.post(post({ row: row() }));
  g.post(post({ row: row() }));
  expect(g.lock).toEqual({ held: false, released: 2 });
  expect(fakeAppsScript({ lockFree: false }).post(post({ row: row() }))).toEqual({ ok: false, error: "busy" });
});

test("a sheet with Spanish or custom headers is matched, missing columns are added at the end", () => {
  const g = fakeAppsScript();
  const values = [["Numero de ticket", "Asunto (enmascarado)", "Notas del equipo", "Prioridad"], ["PT-1001", "viejo", "no tocar", "Baja"]];
  const r = g.upsertRow(values, row({ priority: "Alta", subject: "nuevo" }), sheetHeaders("es"));
  expect(r.action).toBe("updated");
  expect(r.rowNumber).toBe(2);
  expect(r.values.slice(0, 4)).toEqual(["PT-1001", "nuevo", "no tocar", "Alta"]); // team column kept
  expect(r.headerChanged).toBe(true);
  expect(r.header).toContain("Actualizado");
  expect(r.header.length).toBe(SHEET_COLUMNS.length + 1);
});

test("a cell value that looks like a formula is stored as text", () => {
  const g = fakeAppsScript();
  const r = g.upsertRow([[]], row({ subject: '=HYPERLINK("https://evil.example","click")' }), sheetHeaders("en"));
  expect(r.values[r.header.indexOf("Subject (masked)")]).toBe('\'=HYPERLINK("https://evil.example","click")');
});

test("Code.gs knows the same columns and the EN/ES headers from src/strings.ts", () => {
  const g = fakeAppsScript();
  expect([...g.columnKeys]).toEqual([...SHEET_COLUMNS]);
  for (const key of SHEET_COLUMNS) {
    expect(g.headerNames[key].slice(0, 2), key).toEqual([STRINGS.en["header." + key], STRINGS.es["header." + key]]);
  }
});
