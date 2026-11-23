// Card numbers, CVVs, one-time codes and labeled passwords in the subject are
// masked before they reach Slack or the Sheet, in English and Spanish.
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { classify } from "../src/classify.ts";
import { maskSensitive, safeSubject } from "../src/mask.ts";
import { normalize } from "../src/normalize.ts";
import { buildSheetRow } from "../src/sheets.ts";
import { buildSlackMessage } from "../src/slack.ts";
import { startRig, ticketEvent, type Rig } from "./helpers.ts";

const SUBJECTS = {
  en: ["My card 0000 1234 5678 9012 was stolen", "Lost card, CVV 123 is on the back",
    "Stolen card, the code is 482913", "Hacked: my password is Sunflower2024"],
  es: ["Me robaron la tarjeta 0000-1234-5678-9012", "Perdí la tarjeta, el CVV 123 está atrás",
    "Me robaron la tarjeta, el código es 482913", "Me hackearon, mi contraseña es Girasol2024"],
};
const LEAKS = [/(?:\d[ .-]?){12,18}\d/, /CVV 123/, /482913/, /Sunflower2024/, /Girasol2024/];

describe("maskSensitive (copied from bilingual-lead-followup)", () => {
  test.each([
    ["card with spaces", "card 0000 1234 5678 9012 please", "card [CARD NUMBER MASKED] please"],
    ["CVV", "cvv: 123", "cvv: [CODE MASKED]"],
    ["code in two groups", "código 123 456", "código [CODE MASKED]"],
    ["Spanish password", "contraseña: Girasol2024", "contraseña: [PASSWORD MASKED]"],
    ["password is wrong stays readable", "my password is wrong", "my password is wrong"],
    ["NIP (Mexican PIN)", "NIP 4321", "NIP [CODE MASKED]"],
    ["NIP in a sentence", "mi nip es 4321", "mi nip es [CODE MASKED]"],
    ["code in 2-2-2 groups with spaces", "código: 12 34 56", "código: [CODE MASKED]"],
    ["OTP in 2-2-2 groups with dashes", "OTP 12-34-56", "OTP [CODE MASKED]"],
    ["a word that only contains nip is left alone", "snippet 1234", "snippet 1234"],
  ])("%s", (_name, input, expected) => {
    expect(maskSensitive(input).text).toBe(expected);
  });

  test("subjects are masked first, then cut to 120 characters", () => {
    const long = "a".repeat(110) + " 0000 1234 5678 9012";
    const out = safeSubject(long, 120);
    expect(out.length).toBeLessThanOrEqual(120);
    expect(out).not.toMatch(/\d{4}/);
    expect(out.endsWith("…")).toBe(true);
  });
});

describe.each(["en", "es"] as const)("Slack payload and Sheet row (%s)", (lang) => {
  test.each(SUBJECTS[lang])("%s", (subject) => {
    const n = normalize(ticketEvent({ subject }));
    if (!n.ok) throw new Error("bad event");
    const result = classify(n.ticket);
    const slack = buildSlackMessage(n.ticket, result, lang, lang, "");
    const row = buildSheetRow(n.ticket, result, lang, lang, "", "2026-11-23T14:00:00Z");
    for (const text of [slack.text, row.subject]) {
      expect(text).toMatch(/MASKED/);
      for (const leak of LEAKS) expect(text).not.toMatch(leak);
    }
  });
});

describe("end to end through the server", () => {
  let rig: Rig;
  beforeAll(async () => { rig = await startRig(); });
  afterAll(async () => { await rig.close(); });

  test("what mock Slack and the Sheet received has no sensitive values", async () => {
    for (const subject of [...SUBJECTS.en, ...SUBJECTS.es]) {
      expect((await rig.send(ticketEvent({ subject }))).status).toBe(202);
    }
    const received = [...rig.sinks.messages.map((m) => m.text), JSON.stringify(rig.sinks.sheet.values())];
    expect(rig.sinks.messages.length).toBe(8); // all urgent: card, takeover
    for (const text of received) for (const leak of LEAKS) expect(text).not.toMatch(leak);
  });
});
