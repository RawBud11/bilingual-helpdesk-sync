// Every text exists in English and Spanish, and nothing we write asks for a
// card number, PIN, CVV, password or code, or promises a dispute outcome.
import { expect, test } from "vitest";
import { CATEGORIES, LANGUAGES, PRIORITIES } from "../src/config.ts";
import { foldText } from "../src/language.ts";
import { SHEET_COLUMNS } from "../src/sheets.ts";
import { STRINGS, t } from "../src/strings.ts";

const { en, es } = STRINGS;

// Same text in both languages on purpose.
const SAME_IN_BOTH = ["value.no", "slack.title", "log.to_slack"];

test("same keys in English and Spanish", () => {
  expect(Object.keys(es).sort()).toEqual(Object.keys(en).sort());
});

test("no Spanish value is a copy of the English one", () => {
  const copies = Object.keys(en).filter((k) => en[k] === es[k] && !SAME_IN_BOTH.includes(k));
  expect(copies).toEqual([]);
});

test("same placeholders in both languages", () => {
  const names = (text: string) => (text.match(/\{\w+\}/g) || []).sort();
  for (const key of Object.keys(en)) expect(names(es[key]), key).toEqual(names(en[key]));
});

test("every category, priority, language, column and reminder has a label in both", () => {
  const keys = [
    ...CATEGORIES.map((c) => "category." + c), ...CATEGORIES.map((c) => "reminder." + c),
    ...PRIORITIES.map((p) => "priority." + p), ...LANGUAGES.map((l) => "language." + l),
    ...LANGUAGES.map((l) => "slack.lang." + l), ...SHEET_COLUMNS.map((c) => "header." + c),
    "reminder.urgent", "urgent_reason.takeover", "urgent_reason.card_lost_stolen", "urgent_reason.unrecognized_charge",
  ];
  for (const key of keys) {
    expect(en[key], key).toBeTruthy();
    expect(es[key], key).toBeTruthy();
  }
});

test("the fixed team reminders say what the plan says", () => {
  expect(en["reminder.charge_dispute"]).toBe("Collect the facts and explain the timeline. Don't promise an outcome.");
  expect(en["reminder.tax_forms"]).toBe("No tax advice. Point to official resources.");
  expect(en["reminder.urgent"]).toMatch(/^A human handles this now\./);
  expect(es["reminder.charge_dispute"]).toContain("No prometas un resultado");
  expect(es["reminder.tax_forms"]).toContain("No des asesoría fiscal");
});

test("Spanish keeps its accents and uses tú", () => {
  expect(es["slack.lang.es"]).toBe("El cliente escribe en español: asigna un agente que hable español.");
  expect(es["category.identity_verification"]).toBe("Verificación de identidad");
  const all = Object.values(es).join(" ");
  expect(all).not.toMatch(/\busted(es)?\b/i);
});

// Phrase-list check, same idea as bilingual-sla-tracker: a sentence fails
// when it has a request word AND a sensitive item. Accents are folded first.
const REQUEST = /\b(send|share|provide|give|tell|type|confirm|ask|request|reply with|what is|need)\b|\b(envia|envianos|manda|comparte|compartenos|dinos|dime|indicanos|escribe|confirma|pide|pidele|solicita|danos|dame|pasanos|necesitamos|cual es)\b/;
const SENSITIVE = /\b(pin|cvv2?|cvc|security code|password|passcode|one[- ]time code|code|otp|card number|full card|contrasena|clave|codigo|numero de (la |tu )?tarjeta)\b/;
function asksForSensitive(text: string): string[] {
  return foldText(text).split(/[.!?\n¿¡:]+/).filter((s) => REQUEST.test(s) && SENSITIVE.test(s));
}

test("the checker catches the obvious requests, EN and ES", () => {
  for (const bad of ["Ask the customer for their CVV.", "Send us your PIN.", "Pídele el código al cliente.",
    "Envíanos tu contraseña.", "Confirma el número de tu tarjeta."]) {
    expect(asksForSensitive(bad), bad).not.toEqual([]);
  }
});

test.each(["en", "es"] as const)("no %s string asks for a card number, PIN, CVV, password or code", (lang) => {
  for (const [key, value] of Object.entries(STRINGS[lang])) expect(asksForSensitive(value), key).toEqual([]);
});

test("no string promises an outcome", () => {
  const PROMISES = /we will refund|we'll refund|you will get your money|guarantee|te devolveremos|te reembolsaremos|garantizamos|te aseguramos/i;
  for (const value of [...Object.values(en), ...Object.values(es)]) expect(value).not.toMatch(PROMISES);
});

test("t() fills placeholders and falls back to English, then the key", () => {
  expect(t("es", "slack.subject", { subject: "Hola" })).toBe("Asunto: Hola");
  expect(t("pt", "value.yes")).toBe("Yes");
  expect(t("en", "no.such.key")).toBe("no.such.key");
});
