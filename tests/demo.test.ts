// The scripted demo end to end (real servers on 127.0.0.1, one real 1 s wait
// for the Slack 429), in English and Spanish. Checks the counts and that
// every expected line shows up.
import { describe, expect, test } from "vitest";
import { runDemo } from "../scripts/demo.ts";
import { tempDir } from "./helpers.ts";

describe.each(["en", "es"] as const)("npm run demo (%s)", (lang) => {
  test("scenario counts and lines", { timeout: 20_000 }, async () => {
    const lines: string[] = [];
    const r = await runDemo(lang, tempDir(), (line) => lines.push(line));
    const out = lines.join("\n");
    expect(r.stats).toEqual({
      received: 14, accepted: 9, rejected: 3, duplicates: 2,
      slackPosts: 5, sheetInserted: 7, sheetUpdated: 2, failed: 0,
    });
    expect(r.sheetRows.length).toBe(8); // header + 7 tickets
    expect(r.slackMessages.length).toBe(5);
    if (lang === "en") {
      expect(out).toContain("DEMO MODE: Slack and Sheets are local mocks");
      expect(out).toContain("PT-1102  created  accepted  Urgent  Card lost or stolen  Spanish  -> Slack, Sheet");
      expect(out).toContain("PT-1103  created  duplicate (ignored)");
      expect(out).toContain("rejected  unsigned request -> 401");
      expect(out).toContain("rejected  stale timestamp -> 401");
      expect(out).toContain("rejected  bad signature (tampered body or wrong secret) -> 401");
      expect(out).toContain("(Slack 429 -> waited 1s, retry ok)");
      expect(out).toContain("PT-1101  updated  accepted  Urgent  Fees  English  -> Sheet  (Slack already posted)");
    } else {
      expect(out).toContain("MODO DEMO: Slack y Sheets son simulaciones locales");
      expect(out).toContain("PT-1102  creado  aceptado  Urgente  Tarjeta perdida o robada  Español  -> Slack, Hoja");
      expect(out).toContain("El cliente escribe en español: asigna un agente que hable español.");
      expect(out).toContain("rechazado  solicitud sin firma -> 401");
    }
    // Masked and escaped in what Slack received.
    const slack = r.slackMessages.join("\n");
    expect(slack).toContain("[CARD NUMBER MASKED]");
    expect(slack).toContain("[CODE MASKED]");
    expect(slack).not.toMatch(/0000 1234|482913|<!channel>/);
  });
});
