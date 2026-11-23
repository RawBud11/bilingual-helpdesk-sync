// Decide category, priority and "needs a human" for one ticket.
//
// The keyword rules are copied from bilingual-ticket-triage
// (ticket_triage/rules.py, RULES), ported to TypeScript; not imported across
// repos. The three urgent rules (takeover, card_lost_stolen,
// unrecognized_charge) run on EVERY ticket, whatever category the helpdesk
// sent: a stolen card filed as "general question" is still urgent.
// The other rules are only a safety net for tickets with no valid category.
// Since review rounds 1 and 2 the urgent rules have MORE patterns than
// triage's (marked "added" below; listed in NOTES.md so they can be backported).
// takeover is checked first, so "a login I don't recognize" is account
// access, not a charge dispute.
//
// Patterns run on folded text (lowercase, no accents), on the masked subject
// plus body. The body is used here, in memory, and never sent anywhere.
import {
  CATEGORIES, CATEGORY_PRIORITY_FLOOR, NEEDS_HUMAN, higherPriority,
  type Category, type Priority,
} from "./config.ts";
import { foldText } from "./language.ts";
import { maskSensitive } from "./mask.ts";
import { STRINGS } from "./strings.ts";

type Rule = { id: string; category: Category; floor?: Priority; patterns: RegExp[] };

const rule = (id: string, category: Category, floor: Priority | undefined, patterns: string[]): Rule =>
  ({ id, category, floor, patterns: patterns.map((p) => new RegExp(p)) });

export const RULES: Rule[] = [
  // --- Urgent: always posted to Slack, always a human --------------------
  rule("takeover", "account_access", "urgent", [
    String.raw`\b(hacked|hackearon|hackeo|hackear|jaquearon)\b`,
    String.raw`\b(someone|somebody) (changed|reset|got into|get into|logged into|logged in)`,
    String.raw`\b(password|email) (was|has been) changed\b.{0,40}\b(didn'?t|did not|never)\b`,
    String.raw`\bi (didn'?t|did not|never) change (it|my)\b`,
    String.raw`\blogins? from a (phone|device|computer)`,
    String.raw`\b(code|codigo)\b.{0,40}\b(never asked|didn'?t ask|did not ask|no pedi|no solicite|never requested|didn'?t request|did not request)`,
    String.raw`\bcambiaron (mi|la|el) (contrasena|correo|clave|numero)`,
    String.raw`\balguien (cambio|entro|se metio)\b`,
    String.raw`\b(yo no fui|no cambie (mi|la|el))\b`,
    // Scams that aim at the account: fake agents, phishing, asking for codes.
    String.raw`\b(phishing|scam|scammed|scammer)\b`,
    String.raw`\bfake (puentara )?(agent|rep|support|call|email|website|site)\b`,
    String.raw`\b(agente|asesor|llamada|correo|pagina) fals[oa]\b`,
    // Added in review round 1: more takeover wording, EN and ES.
    String.raw`\b(hackead[oa]|compromised|comprometid[oa])\b`,
    String.raw`\b(someone|somebody|alguien) (is |was |esta |estuvo )?(in|inside|into|accessed|has access to|got access to|using|usando|entro a|entro en|inicio sesion en|se metio a|se metio en) (my|mi) (account|cuenta)\b`,
    String.raw`\bentraron (a|en) mi cuenta\b`,
    String.raw`\bme (robaron|hackearon|quitaron) (la|mi) cuenta\b`,
    String.raw`\b(took|taken) over\b`,
    String.raw`\b(wasn'?t me|was not me|no fui yo)\b`,
    // An unknown device or login. "new device" only with "logged/signed in",
    // so "how do I install the app on my new device?" stays a question.
    String.raw`\b(unknown|unrecognized|unfamiliar|strange) (device|phone|computer|login|sign[- ]in|session)s?\b`,
    String.raw`\bnew (device|phone|computer)s? (logged|signed) in`,
    String.raw`\b(login|log ?in|sign[- ]in|device|session)s?\b.{0,30}\b(i )?(don'?t|do not) recogni[sz]e`,
    String.raw`\b(dispositivo|sesion|inicio de sesion)\b.{0,30}\b(no reconozco|desconocid[oa])\b`,
    // Someone calling or texting and asking for a code (a fake agent).
    String.raw`\b(called|call|texted|text|sms|message|email)\b.{0,60}\b(asked|asking) (me )?for (my|a|the) (code|pin|password)`,
    String.raw`\b(llamaron|llamo|escribieron|mensaje|correo|sms)\b.{0,60}\b(pidiendo|pidieron|pidio|piden)\b.{0,20}\b(codigo|clave|contrasena|nip|pin)\b`,
    // Added in review round 2: impersonation, fake agents, phishing.
    String.raw`\bsuplant\w*`,
    String.raw`\b(se hizo pasar|hacerse pasar|se hacen pasar|se hicieron pasar|pretending to be|pretended to be|posing as|impersonat\w*)`,
    String.raw`\b(said|dijo|dijeron) (they were|he was|she was|it was|ser|que era|que eran)\b.{0,30}\b(support|soporte|puentara|agent|agente|bank|banco|asesor)\b`,
    String.raw`\b(gave|shared|told|di|le di|comparti|le comparti|pase|le pase) (him |her |them )?(my|mi|el|the) (code|pin|password|codigo|clave|contrasena|nip)\b`,
    String.raw`\b(asked|asking|pidieron|pidio|piden|pidiendo)\b.{0,30}\b(code|pin|password|clave|codigo|contrasena|nip)\b.{0,40}\b(whatsapp|text|sms|call|phone|llamada|telefono|mensaje|correo|email|instagram|facebook)\b`,
    String.raw`\b(whatsapp|text|texted|sms|llamada|mensaje|correo|instagram|facebook)\b.{0,60}\b(asked|asking|pidieron|pidio|piden|pidiendo)\b.{0,30}\b(code|pin|password|clave|codigo|contrasena|nip)\b`,
    // A link in a text is the classic phishing message. An email link alone
    // is not (password reset emails have links), so email needs "click here".
    String.raw`\b(text|texted|sms|mensaje de texto|whatsapp)\b.{0,60}\b(link|enlace|click|clic)\b`,
    String.raw`\b(email|message|correo|mensaje)\b.{0,60}\b(click here|haz clic aqui|da clic aqui|clic aqui|click this link|click the link|entra al enlace|ingresa al enlace)\b`,
    // Added in review round 2: SIM swap, phone number changed by someone else.
    String.raw`\bsim\b.{0,20}\b(swap|swapped|swapping|cambiada|cambiaron|duplicada|duplicaron|clonada|clonaron)\b`,
    String.raw`\b(swap|duplicaron|duplicado de|cambiaron|clonaron)\b.{0,10}\b(my |mi |la )?sim\b`,
    String.raw`\b(someone|somebody|alguien)\b.{0,30}\b(changed|cambio|cambiaron)\b.{0,10}\b(my|mi) (phone )?(number|numero)\b`,
    String.raw`\b(changed|cambio|cambiaron)\b.{0,10}\b(my|mi) (phone )?(number|numero)\b.{0,40}\b(without me|without my|sin mi permiso|sin avisarme|no fui yo|wasn'?t me|i didn'?t)`,
    // Added in review round 2: login alerts and logins from far away. Only a
    // login that happened ("a login", "logged in"), so "can I log in from
    // another country?" stays a question.
    String.raw`\b(login|log ?in|sign[- ]in) (alert|notification|warning)s?\b`,
    String.raw`\balerta de (inicio de sesion|acceso|ingreso)\b`,
    String.raw`\b(a login|a sign[- ]in|logins|logged in|signed in|un inicio de sesion|inicio sesion|iniciaron sesion|accedieron)\b.{0,40}\b(another country|other country|different country|unknown location|otro pais|ubicacion desconocida|el extranjero)\b`,
    // A lost or stolen phone that is still logged in to the app.
    String.raw`\b(lost|stole)( my)? (phone|cell|mobile)\b(?! ?(charger|case|cover|cable|number|bill|plan))`,
    String.raw`\b(phone|cell|mobile)( was| got)? (lost|stolen)\b`,
    String.raw`\b(perdi|perdio|robaron|extravie)( mi| el)? (celular|telefono|movil)\b`,
    String.raw`\b(celular|telefono|movil) (robado|perdido|extraviado)\b`,
  ]),
  rule("card_lost_stolen", "card_lost_stolen", "urgent", [
    String.raw`\b(lost|stolen|stole|missing)\b.{0,40}\b(card|wallet)\b`,
    String.raw`\b(card|wallet)\b.{0,40}\b(lost|stolen|missing)\b`,
    String.raw`\bcan'?t find my (debit |credit )?card\b`,
    // "cloned" only next to card words ("I cloned the repo" is not fraud).
    String.raw`\bcard\b.{0,30}\bcloned\b`, String.raw`\bcloned\b.{0,30}\bcard\b`,
    String.raw`\btarjeta\b.{0,30}\b(clonaron|clonada|clonado)\b`,
    String.raw`\b(clonaron|clonada|clonado)\b.{0,30}\btarjeta\b`,
    String.raw`\b(robaron|robo|robada|robado|perdi|perdio|perdida|extravie|extraviada)\b.{0,40}\b(tarjeta|cartera|billetera)\b`,
    String.raw`\b(tarjeta|cartera|billetera)\b.{0,40}\b(robada|robaron|perdida|extraviada)\b`,
    String.raw`\bno encuentro (mi|la) tarjeta\b`,
    // Added in review round 1: skimming, "card is gone", Spanglish.
    String.raw`\bskimm(ed|er|ing)\b`,
    String.raw`\bcard (is|was|got) (gone|taken)\b`,
    String.raw`\bcard\b.{0,30}\b(robada|robaron|perdida|perdi|extraviada)\b`,
    String.raw`\b(robaron|perdi|perdio|extravie)\b.{0,30}\bcard\b`,
    String.raw`\btarjeta\b.{0,30}\b(stolen|lost)\b`,
    // Added in review round 2: card left in or kept by an ATM.
    String.raw`\b(left|forgot|deje|olvide)\b.{0,30}\b(card|tarjeta)\b.{0,30}\b(atm|cajero)\b`,
    String.raw`\b(cajero|atm)\b.{0,30}\b(se quedo con|se trago|retuvo|kept|retained|swallowed|ate|took)\b.{0,20}\b(my |mi |la )?(card|tarjeta)\b`,
  ]),
  rule("unrecognized_charge", "charge_dispute", "urgent", [
    // "I didn't authorize it" is always fraud wording. "didn't make it" is
    // too, except "didn't make it to/in/on/back/home" (late, not fraud).
    String.raw`\b(didn'?t|did not|never) (authori[sz]e|authori[sz]ed)\b`,
    String.raw`\b(didn'?t|did not|never) (make|made)\b(?! it (to|in|on|back|home)\b)`,
    String.raw`\b(don'?t|do not) recogni[sz]e\b`,
    String.raw`\bunauthori[sz]ed\b`,
    String.raw`\bsomeone used my card\b`,
    String.raw`\b(fraud|fraudulent|fraude|fraudulent[oa])\b`,
    String.raw`\b(estafa|estafaron|estafado|estafada)\b`,
    String.raw`\bwithout my (permission|consent)\b`,
    String.raw`\bno (lo |la )?reconozco\b`,
    String.raw`\byo no (lo |la )?(hice|autorice)\b`,
    String.raw`\bno (lo |la )?autorice\b`,
    String.raw`\b(compra|cargo|cobro|pago|retiro)s? que no (hice|autorice|reconozco)\b`,
    String.raw`\bsin mi (permiso|autorizacion)\b`,
    String.raw`\bme (sacaron|robaron) (dinero|plata)\b`,
    String.raw`\balguien uso mi tarjeta\b`,
    // Added in review round 1. "strange/weird" only next to a money word,
    // so "weird bug" or "error raro en la app" stay normal tickets.
    String.raw`\b(someone|somebody) (is )?using my card\b`,
    String.raw`\balguien (esta usando|usa) mi tarjeta\b`,
    String.raw`\bsuspicious (transaction|charge|payment|activity|purchase|transfer|withdrawal)s?\b`,
    String.raw`\b(transaccion|cargo|cobro|movimiento|actividad|compra|pago|retiro)(s|es)? sospechos[oa]s?\b`,
    String.raw`\b(strange|weird|odd|unknown|unfamiliar) (charges?|purchases?|transactions?|payments?|withdrawals?)\b`,
    String.raw`\b(movimiento|cobro|cargo|compra|transaccion|retiro)(s|es)? (raros?|raras?|extran[oa]s?|desconocid[oa]s?)\b`,
    String.raw`\b(money|funds) (is |are )?(missing|gone)\b`, String.raw`\bmissing (money|funds)\b`,
    String.raw`\bme vaciaron\b`, String.raw`\bdesaparecio (el |mi )?dinero\b`,
    // Added in review round 2: money moved without permission. "sent me" is
    // left out on purpose: "someone sent me money" is good news.
    String.raw`\b(someone|somebody|alguien) (withdrew|took|sent|transferred|moved|stole|saco|retiro|transfirio|envio|se llevo|robo)\b(?! (me|us)\b).{0,30}(money|funds|\$|dinero|plata|from my account|de mi cuenta|\d)`,
    String.raw`\b(transfers?|charges?|payments?|withdrawals?)\b.{0,40}\bi (didn'?t|did not|never) (send|sent|request|requested|withdraw|withdrew|make|made)\b`,
    String.raw`\bi (didn'?t|did not|never) (request|requested|withdraw|withdrew)\b.{0,40}\b(transfers?|charges?|payments?|withdrawals?|money)\b`,
    String.raw`\b(transferencia|cargo|cobro|pago|retiro|compra|envio)s? que (yo )?no (envie|retire|pedi|solicite|transferi|hice|autorice)\b`,
    String.raw`\bno (envie|retire|pedi|solicite|transferi)\b.{0,30}\b(transferencias?|retiros?|dinero|plata|cobros?|cargos?|pagos?)\b`,
    // Used abroad: only "was used" (it happened), not "can it be used abroad?".
    String.raw`\b(card|tarjeta)\b.{0,20}\b(was used|got used|has been used|fue usada|fue utilizada)\b.{0,40}\b(another country|abroad|overseas|otro pais|el extranjero|exterior)\b`,
    String.raw`\b(usaron|utilizaron) (mi|la) tarjeta\b.{0,40}\b(otro pais|el extranjero|exterior)\b`,
  ]),
  // --- Clear but not urgent (safety net when the category is missing) -----
  rule("dispute", "charge_dispute", "high", [
    String.raw`\bdispute\b`, String.raw`\brefund`, String.raw`\b(charged|billed)( me)? twice\b`,
    String.raw`\bdouble charged\b`, String.raw`\bcancel+ed\b.{0,40}\bcharg`,
    String.raw`\bcharg\w*\b.{0,40}\bcancel+ed\b`, String.raw`\bwrong amount\b`,
    String.raw`\bdisputa`, String.raw`\breembolso`, String.raw`\bdevolucion\b`, String.raw`\bdevuelvan\b`,
    String.raw`\bcobr\w* dos veces\b`, String.raw`\bdoble cobro\b`, String.raw`\bsiguen cobrando\b`,
    String.raw`\bcobraron de mas\b`,
  ]),
  rule("tax_forms", "tax_forms", undefined, [
    String.raw`\b1099\b`, String.raw`\bw-?8 ?ben\b`, String.raw`\bw-?9\b`, String.raw`\btax (form|document)`,
    String.raw`\btaxes\b`, String.raw`\bimpuestos?\b`, String.raw`\bformulario fiscal`,
  ]),
  rule("identity", "identity_verification", undefined, [
    String.raw`\bidentity\b`, String.raw`\bidentidad\b`, String.raw`\bselfie\b`, String.raw`\b(passport|pasaporte)\b`,
    String.raw`\bid verification\b`, String.raw`\bkyc\b`, String.raw`\bverification (stuck|pending|rejected|failed)`,
    String.raw`\bverificacion\b.{0,30}\b(pendiente|rechaz)`,
  ]),
  rule("access", "account_access", undefined, [
    String.raw`\b(can'?t|cannot|unable to) (log ?in|sign in|access|get into)\b`, String.raw`\blocked out\b`,
    String.raw`\baccount (is )?locked\b`, String.raw`\bforgot (my )?password\b`, String.raw`\breset (my )?password\b`,
    String.raw`\bpassword reset\b`, String.raw`\binvalid credentials\b`, String.raw`\blogin code\b`,
    String.raw`\bno puedo (entrar|iniciar sesion|acceder|ingresar)\b`, String.raw`\bcuenta (esta )?bloqueada\b`,
    String.raw`\bolvide (mi )?contrasena\b`, String.raw`\brestablecer`, String.raw`\bno me llega el codigo\b`,
    String.raw`\bdatos son incorrectos\b`,
  ]),
  rule("transfer", "transfer_failed_pending", undefined, [
    String.raw`\btransfer`, String.raw`\bwire\b`, String.raw`\bsent\b.{0,40}\bfail`, String.raw`\benvie\b.{0,40}\bfallo\b`,
  ]),
  rule("fees", "fees", undefined, [
    String.raw`\bfees?\b`, String.raw`\bcomision`, String.raw`\bhow much does it cost\b`, String.raw`\bcuanto cuesta\b`,
    String.raw`\bmonthly charge\b`, String.raw`\bcargo mensual\b`,
  ]),
  rule("app_bug", "app_bug", undefined, [
    String.raw`\bcrash`, String.raw`\bfreez`, String.raw`\bblank screen\b`, String.raw`\bdoes nothing\b`,
    String.raw`\bwon'?t (load|open)\b`, String.raw`\bbug\b`, String.raw`\bglitch`, String.raw`\bse cierra\b`,
    String.raw`\bse cerro\b`, String.raw`\bse congela\b`, String.raw`\bpantalla en blanco\b`,
    String.raw`\bno hace nada\b`, String.raw`\bno carga\b`, String.raw`\bse traba\b`,
  ]),
];

export type Classification = {
  category: Category;
  categorySource: "helpdesk" | "keywords" | "default";
  priority: Priority;
  helpdeskPriority: Priority;
  urgentRule: string;   // "" when no urgent rule matched
  urgentCategory: Category | "";  // the category that urgent rule points to
  needsHuman: boolean;
};

// "Charge dispute", "disputa de cargo", "charge_dispute" -> "charge_dispute".
export function categoryFromHelpdesk(value: unknown): Category | "" {
  const folded = foldText(value).replace(/[\s-]+/g, "_");
  if (!folded) return "";
  for (const id of CATEGORIES) {
    const names = [id, STRINGS.en["category." + id], STRINGS.es["category." + id]]
      .map((n) => foldText(n).replace(/[\s-]+/g, "_"));
    if (names.includes(folded)) return id;
  }
  return "";
}

// Zendesk sends low/normal/high/urgent. Freshdesk sends 1-4 or Low/Medium/
// High/Urgent. Spanish labels work too. Anything else counts as "normal".
const PRIORITY_ALIASES: Record<string, Priority> = {
  low: "low", "1": "low", baja: "low",
  normal: "normal", medium: "normal", "2": "normal", media: "normal",
  high: "high", "3": "high", alta: "high",
  urgent: "urgent", "4": "urgent", urgente: "urgent",
};
export function priorityFromHelpdesk(value: unknown): Priority {
  return PRIORITY_ALIASES[foldText(value)] || "normal";
}

export function matchRules(text: string): Rule[] {
  const folded = foldText(maskSensitive(text).text);
  return RULES.filter((r) => r.patterns.some((p) => p.test(folded)));
}

export function classify(input: { subject: string; body: string; category: unknown; priority: unknown }): Classification {
  const hits = matchRules(input.subject + "\n" + input.body);
  const urgent = hits.find((r) => r.floor === "urgent");
  const fromHelpdesk = categoryFromHelpdesk(input.category);

  let category: Category;
  let categorySource: Classification["categorySource"];
  if (fromHelpdesk) {
    category = fromHelpdesk;
    categorySource = "helpdesk";
  } else if (hits.length) {
    // Rules are listed by importance, so an urgent rule wins over "fees".
    category = (urgent || hits[0]).category;
    categorySource = "keywords";
  } else {
    category = "general_question";
    categorySource = "default";
  }

  const helpdeskPriority = priorityFromHelpdesk(input.priority);
  let priority = higherPriority(helpdeskPriority, CATEGORY_PRIORITY_FLOOR[category]);
  // Every matching rule passes on its floor (a "refund" ticket is at least
  // high), and an urgent rule makes the ticket urgent whatever the category.
  for (const r of hits) priority = higherPriority(priority, r.floor);

  return {
    category,
    categorySource,
    priority,
    helpdeskPriority,
    urgentRule: urgent ? urgent.id : "",
    urgentCategory: urgent ? urgent.category : "",
    needsHuman: priority === "urgent" || NEEDS_HUMAN[category],
  };
}
