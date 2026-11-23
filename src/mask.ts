// Copied from bilingual-lead-followup (src/mask.js), which copied it from
// bilingual-sla-tracker (src/mask.js), a port of bilingual-faq-chatbot
// (chatbot/mask.py). Same patterns, now in TypeScript; not imported across repos.
//
// Why here: customers paste card numbers and codes into ticket subjects. The
// subject goes to Slack and the Sheet, so it always goes through
// maskSensitive() first. The ticket body is never sent anywhere.
// Limits (same as mask.py): names, account numbers and passwords typed with
// no label ("Sunflower2024! log me in") are NOT masked. PASSWORD_RE also
// hides punctuation stuck to the password, and CODE_RE can hide harmless
// numbers ("error code 5003"). Hiding too much is safer than too little.
// JavaScript note: \b only knows ASCII letters, so accented words are written
// out in full in the patterns below.

export const CARD_MASK = "[CARD NUMBER MASKED]";
export const CODE_MASK = "[CODE MASKED]";
export const PASSWORD_MASK = "[PASSWORD MASKED]";

// 13 to 19 digits, optionally split by spaces, dashes or dots ("0000 1234 ...").
const CARD_RE = /(?<!\d)(?:\d[ .-]?){12,18}\d(?!\d)/g;

// "CVV 123", "cvc: 1234", "código de seguridad 123".
const CVV_RE = /\b(cvv2?|cvc|security code|c[oó]digo de seguridad)\b(\D{0,12}?)(\d{3,4})(?!\d)/gi;

// "code 482913", "el código es 482913", "PIN 1234", "OTP: 9921",
// and codes typed in groups: "código 123 456", "code 123-456",
// "OTP 12-34-56". "NIP" is the Mexican word for PIN ("mi nip es 4321");
// added in review round 1, together with the 2-2-2 groups.
const CODE_RE = new RegExp(
  "\\b(one[- ]time code|verification code|otp|code|c[oó]digo|clave|pin|nip|passcode|token)(?![a-z])" +
  "(\\D{0,25}?)(\\d{2}[ -]\\d{2}[ -]\\d{2}|\\d{3,4}[ -]\\d{3,4}|\\d{4,8})(?!\\d)", "gi");

// A password typed after a label ("my password is Sunflower2024!",
// "contraseña: Girasol2024", "mi clave es ..."). Only the next word is hidden.
// Common words after "is" / "es" are left alone, so "my password is wrong"
// and "mi contraseña es incorrecta" stay readable.
const NOT_A_PASSWORD =
  "wrong|incorrect|invalid|not|expired|correct|right|too|still|being|blocked|locked|the|a|an|my" +
  "|same|old|new|fine|ok|okay|good|bad|weak|strong|case|different|working|broken|gone|missing" +
  "|required|needed|and|but|or|in|on|for|that|this|it|also|very|already|now|no|never|reset" +
  "|incorrecta|incorrecto|correcta|correcto|invalida|inválida|mala|malo|muy|demasiado|la|el|una" +
  "|un|mi|igual|misma|mismo|bloqueada|vieja|nueva|diferente|otra|corta|larga|segura|debil|débil" +
  "|que|y|o|pero|para|de|en|ya|ahora|tambien|también|nunca";
// (?![\wáéíóúñ]) plays the role of Python's Unicode \b after the word.
const PASSWORD_RE = new RegExp(
  "\\b(password|passcode|pass word|pw|pwd|contrase[nñ]a|clave)" +
  "(\\s*[:=]\\s*|\\s+(?:is|es)\\s*:?\\s*)" +
  "(?!(?:" + NOT_A_PASSWORD + ")(?![\\wáéíóúñ]))(\\S{3,})", "gi");

// Returns the masked text and how many items were hidden.
export function maskSensitive(text: unknown): { text: string; count: number } {
  let count = 0;
  const replaceWith = (mask: string) => () => { count++; return mask; };
  const keepLabelAs = (mask: string) => (_whole: string, label: string, between: string) => {
    count++;
    return label + between + mask;
  };
  let out = String(text == null ? "" : text);
  // Cards first (longest digit runs), then CVVs, then passwords before codes,
  // so "mi clave es 4821" is hidden as a password.
  out = out.replace(CARD_RE, replaceWith(CARD_MASK));
  out = out.replace(CVV_RE, keepLabelAs(CODE_MASK));
  out = out.replace(PASSWORD_RE, keepLabelAs(PASSWORD_MASK));
  out = out.replace(CODE_RE, keepLabelAs(CODE_MASK));
  return { text: out, count };
}

// Masked, on one line, cut to `max` characters (with "…" when cut).
export function safeSubject(subject: unknown, max: number): string {
  const masked = maskSensitive(subject).text.replace(/\s+/g, " ").trim();
  return masked.length > max ? masked.slice(0, max - 1).trimEnd() + "…" : masked;
}
