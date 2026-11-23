// Detect whether a ticket is written in English, Spanish, both, or neither.
//
// Copied from bilingual-lead-followup (src/lang.js: detectLanguage, foldText),
// the newer copy of bilingual-sla-tracker (src/language.js). Same word lists
// and rules, now in TypeScript; not imported across repos. The sales words that
// lead-followup added (demo, invoice, precio...) are kept: they do no harm.
//
// Why a word count and not a library: zero dependencies, and every rule can be
// explained on a call. Spanish gets a point for each word with an accent, ñ, ¿
// or ¡. Words that exist in both languages ("no", "me", "a") are left out on
// purpose.
import type { Language } from "./config.ts";

const EN_WORDS = toWordSet(
  "the and is are was were my i you your it its to of in for on with this that " +
  "have has had not cant can't dont don't didnt didn't doesnt doesn't wont won't " +
  "why what how when where do does did be been please thanks thank help hi hello " +
  "card account money charge charged payment transfer still yet never again from " +
  "at but there they we will would can get got know just an if or so after since " +
  "also need want which any all some it's im i'm sent pending login password " +
  "demo invoice invoices invoicing clients team see works work like looking");

const ES_WORDS = toWordSet(
  "el la los las del que y en un una es mi mis por para con se lo le su al pero " +
  "como cuando donde porque ya sin hay yo tu tengo puedo quiero necesito ayuda " +
  "tarjeta cuenta dinero cobro cargo pago transferencia gracias hola favor sigue " +
  "desde todavia nunca otra vez esta este estoy son fue muy mas hace dice pasa " +
  "dias cuanto cual tienen llega llego robaron perdi contrasena hicieron pedi " +
  "factura facturas facturar clientes equipo ver precio cuesta usando alguien");

const SPANISH_MARKS = "áéíóúñ¿¡";

function toWordSet(words: string): Set<string> {
  return new Set(words.split(/\s+/).filter(Boolean));
}

// Lowercase, no accents, curly apostrophes made straight, single spaces:
// "Me ROBARON la tarjeta" and "me robaron la tarjeta" match.
export function foldText(text: unknown): string {
  return String(text == null ? "" : text)
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[‘’´`]/g, "'")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

// [englishScore, spanishScore] for a piece of text.
export function languageScores(text: string): [number, number] {
  const words = foldText(text).match(/[a-z']+/g) || [];
  let en = 0;
  let es = 0;
  for (const w of words) {
    if (EN_WORDS.has(w)) en++;
    if (ES_WORDS.has(w)) es++;
  }
  for (const w of String(text || "").toLowerCase().split(/\s+/)) {
    if ([...w].some((ch) => SPANISH_MARKS.includes(ch))) es++;
  }
  return [en, es];
}

// "en", "es", "mixed" or "other".
export function detectLanguage(text: string): Language {
  const [en, es] = languageScores(text);
  if (en === 0 && es === 0) return "other";
  // Mixed only when both languages are really there, not one borrowed word
  // like "me hicieron un charge" (that is Spanish with an English noun).
  if (Math.min(en, es) >= 2 && Math.min(en, es) / Math.max(en, es) >= 0.5) return "mixed";
  if (en === es) return "mixed";
  return en > es ? "en" : "es";
}
