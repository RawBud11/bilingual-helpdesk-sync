// The Sheets sender: follows Apps Script's 302 redirect, reads errors from
// the JSON body (Apps Script always answers 200) and retries "busy".
import http from "node:http";
import { afterAll, beforeAll, expect, test } from "vitest";
import { classify } from "../src/classify.ts";
import type { FetchFn } from "../src/http.ts";
import { normalize } from "../src/normalize.ts";
import { buildSheetRow, checkSheetsBody, sendSheetRow, sheetHeaders, type SheetPayload } from "../src/sheets.ts";
import { listen } from "../src/server.ts";
import { ticketEvent } from "./helpers.ts";

// A local server that behaves like script.google.com: POST /exec answers 302
// to another URL, and a GET there returns the JSON result.
const seen: string[] = [];
let server: http.Server;
let base = "";
beforeAll(async () => {
  server = http.createServer((req, res) => {
    seen.push(`${req.method} ${req.url}`);
    if (req.method === "POST" && req.url === "/macros/s/x/exec") {
      req.resume();
      res.writeHead(302, { location: "/macros/echo?user_content_key=abc" });
      res.end();
    } else if (req.method === "GET" && req.url?.startsWith("/macros/echo")) {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true, action: "inserted", row: 2 }));
    } else {
      res.writeHead(404);
      res.end();
    }
  });
  base = await listen(server, "127.0.0.1", 0);
});
afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

function payload(): SheetPayload {
  const n = normalize(ticketEvent({ subject: "Hola" }));
  if (!n.ok) throw new Error("bad");
  return { secret: "s", headers: sheetHeaders("en"), row: buildSheetRow(n.ticket, classify(n.ticket), "es", "en", "", "t") };
}

test("POST answered with 302 is followed with a GET, and the 200 JSON is read", async () => {
  const r = await sendSheetRow(`${base}/macros/s/x/exec`, payload(), { sleep: async () => {} });
  expect(r).toMatchObject({ ok: true, attempts: 1, status: 200 });
  expect(JSON.parse(r.body).action).toBe("inserted");
  expect(seen).toEqual(["POST /macros/s/x/exec", "GET /macros/echo?user_content_key=abc"]);
});

test.each([
  ['{"ok":true,"action":"updated"}', "ok"],
  ['{"ok":false,"error":"busy"}', "retry"],
  ['{"ok":false,"error":"unauthorized"}', { error: "unauthorized" }],
  ["<html>Sign in</html>", { error: "answer is not JSON (check the web app access is set to Anyone)" }],
])("checkSheetsBody(%s)", (text, expected) => {
  expect(checkSheetsBody(text)).toEqual(expected);
});

test("busy (another request holds the lock) is retried; unauthorized is not", async () => {
  const answers = ['{"ok":false,"error":"busy"}', '{"ok":true,"action":"updated"}'];
  const fetchFn: FetchFn = async () => new Response(answers.shift(), { status: 200 });
  expect(await sendSheetRow("http://127.0.0.1:9/x", payload(), { fetchFn, sleep: async () => {} }))
    .toMatchObject({ ok: true, attempts: 2 });

  let calls = 0;
  const denied: FetchFn = async () => { calls++; return new Response('{"ok":false,"error":"unauthorized"}'); };
  expect(await sendSheetRow("http://127.0.0.1:9/x", payload(), { fetchFn: denied, sleep: async () => {} }))
    .toMatchObject({ ok: false, error: "unauthorized" });
  expect(calls).toBe(1);
});

test("Sheet row: masked subject, labels in the output language, no body", () => {
  const n = normalize(ticketEvent({
    ticket_id: "PT-9", subject: "Me robaron la tarjeta 0000 1234 5678 9012", description: "BODY-MARKER", priority: "low",
  }));
  if (!n.ok) throw new Error("bad");
  const row = buildSheetRow(n.ticket, classify(n.ticket), "es", "es", "https://x.example/t/{id}", "2026-11-23T14:00:00Z");
  expect(row).toMatchObject({
    ticket_id: "PT-9", language: "Español", category: "Tarjeta perdida o robada", priority: "Urgente",
    needs_human: "Sí", subject: "Me robaron la tarjeta [CARD NUMBER MASKED]", link: "https://x.example/t/PT-9",
  });
  expect(JSON.stringify(row)).not.toContain("BODY-MARKER");
  expect(sheetHeaders("es").needs_human).toBe("Requiere atención humana");
});
