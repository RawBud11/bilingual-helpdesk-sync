// The customer's language decides the Slack agent line and the Sheet
// Language column. OUTPUT_LANGUAGE only changes our own text.
import { expect, test } from "vitest";
import { classify } from "../src/classify.ts";
import { detectLanguage } from "../src/language.ts";
import { normalize } from "../src/normalize.ts";
import { buildSheetRow } from "../src/sheets.ts";
import { buildSlackMessage } from "../src/slack.ts";
import { ticketEvent } from "./helpers.ts";

test.each([
  ["My transfer is still pending since Monday", "en"],
  ["Mi transferencia sigue pendiente desde el lunes", "es"],
  ["¿Dónde está mi formulario fiscal?", "es"],
  ["Hola, my transfer sigue pending desde el lunes, ¿qué pasa? I need it", "mixed"],
  ["1099", "other"],
  ["me hicieron un charge", "es"],
])("%s -> %s", (text, expected) => {
  expect(detectLanguage(text)).toBe(expected);
});

function message(subject: string, description: string, lang: "en" | "es") {
  const n = normalize(ticketEvent({ subject, description, category: "fees", priority: "high" }));
  if (!n.ok) throw new Error("bad event");
  const language = detectLanguage(subject + "\n" + description);
  const result = classify(n.ticket);
  return {
    slack: buildSlackMessage(n.ticket, result, language, lang, "").text,
    row: buildSheetRow(n.ticket, result, language, lang, "", "x"),
  };
}

test("Spanish customer: the Slack line asks for a Spanish-speaking agent (EN and ES output)", () => {
  const en = message("Pregunta por las comisiones", "¿Cuánto cuesta recibir pagos desde Colombia?", "en");
  expect(en.slack).toContain("Customer writes in Spanish: assign a Spanish-speaking agent.");
  expect(en.row.language).toBe("Spanish");
  const es = message("Pregunta por las comisiones", "¿Cuánto cuesta recibir pagos desde Colombia?", "es");
  expect(es.slack).toContain("El cliente escribe en español: asigna un agente que hable español.");
  expect(es.row.language).toBe("Español");
});

test("English customer: the Slack line says English (EN and ES output)", () => {
  expect(message("Question about fees", "What are the fees for payments from Mexico?", "en").slack)
    .toContain("Customer writes in English.");
  const es = message("Question about fees", "What are the fees for payments from Mexico?", "es");
  expect(es.slack).toContain("El cliente escribe en inglés.");
  expect(es.row.language).toBe("Inglés");
});

test("Spanish output has Spanish headers, labels and accents", () => {
  const es = message("Pregunta", "¿Cuánto cuesta?", "es");
  expect(es.slack).toContain("Comisiones");
  expect(es.row.category).toBe("Comisiones");
  expect(es.row.needs_human).toBe("Sí");
  expect(es.row.last_event).toBe("creado");
});
