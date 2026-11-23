// Urgent cases (lost or stolen card, fraud or a charge the customer doesn't
// recognize, possible account takeover) always reach Slack, in English and
// Spanish, even when the helpdesk says "low" and SLACK_MIN_PRIORITY is
// "urgent". Innocent look-alikes don't.
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { classify } from "../src/classify.ts";
import { startRig, ticketEvent, type Rig } from "./helpers.ts";

const URGENT = {
  en: [
    "I lost my card at the airport", "My wallet was stolen", "I can't find my debit card",
    "There is a charge I didn't make", "I see an unauthorized payment", "This looks like fraud",
    "My account was hacked", "Someone changed my email and I didn't do it",
    "A fake Puentara agent called me", "My phone was stolen and the app is open",
    "I think my card was cloned", "I don't recognize this charge",
    // Added in review round 1.
    "Someone is in my account", "someone accessed my account", "someone took over my account",
    "account compromised", "I think my account was compromised", "unknown device logged into my account",
    "I got an email that my password was changed and it wasn't me",
    "a guy called saying he was from Puentara and asked for my code",
    "I received a text with a code I didn't request", "Strange purchase", "unknown charge on my card",
    "money missing from my account", "someone is using my card", "suspicious transaction",
    "weird charges on my statement", "my card got skimmed", "my card is gone", "there's a login I don't recognize",
    // Added in review round 2: (a) impersonation, (b) money moved, (c) SIM swap,
    // (d) login alerts, (e) card kept at the ATM.
    "someone pretending to be Puentara asked for my PIN", "I gave my code to someone who said they were support",
    "got a text saying my account is locked, click here",
    "someone withdrew $300", "someone withdrew $300 from my account", "there are transfers I didn't send",
    "my card was used in another country and I'm home",
    "my SIM was swapped and now I can't get codes",
    "login alert", "I got a login alert from another country",
    "I left my card in the ATM", "the ATM kept my card",
  ],
  es: [
    "Me robaron la tarjeta", "Perdí mi tarjeta en el taxi", "No encuentro mi tarjeta",
    "Tengo un cobro que no reconozco", "Yo no hice esa compra", "Creo que es fraude",
    "Me hackearon la cuenta", "Cambiaron mi correo y yo no fui", "Me llamó un asesor falso",
    "Me robaron el celular", "Me clonaron la tarjeta", "Alguien usó mi tarjeta",
    // Added in review round 1.
    "mi cuenta fue hackeada", "entraron a mi cuenta", "alguien inició sesión en mi cuenta",
    "me robaron la cuenta", "alguien está usando mi cuenta", "me llamaron de Puentara pidiendo mi código",
    "Movimientos raros", "un cobro extraño", "transacción sospechosa", "me vaciaron la cuenta",
    "me desapareció dinero de la cuenta", "me robaron la card", "Card robada",
    // Added in review round 2 (same five families).
    "me suplantaron", "me pidieron la clave por WhatsApp", "le di mi código a alguien que dijo ser de soporte",
    "Alguien se hizo pasar por mí y cambió mi número",
    "alguien sacó plata de mi cuenta", "hay transferencias que no envié",
    "me duplicaron la SIM y ya no me llegan los códigos",
    "mi cuenta tiene un inicio de sesión desde otro país", "alerta de inicio de sesión",
    "dejé mi tarjeta en el cajero",
  ],
};

const INNOCENT = [
  "I cloned the repo from your docs", "Sorry, I didn't make it to the meeting",
  "I lost my phone charger at your event", "How do I activate my new card?",
  "¿Cómo activo mi tarjeta nueva?", "Perdí la conexión durante la llamada",
  // Added in review round 1.
  "weird bug", "strange error in the app", "error raro en la app", "I lost my password", "perdí la conexión",
  "my card is going to expire", "suspicious of the new fees?", "nuevo dispositivo, ¿cómo instalo la app?",
  "I got a new phone, how do I move the app to my new device?", "Can someone help me log into my account?",
  // Added in review round 2.
  "can I withdraw $300 at an ATM?", "quiero sacar plata de mi cuenta", "how do I send money abroad?",
  "¿cómo transfiero a otro país?", "I changed my phone number, how do I update it?",
  "cambié mi número, ¿cómo lo actualizo?", "I want to log in on a new device", "how do I add a new device",
  "someone sent me money, when will it arrive?", "the password reset email link doesn't work",
  "can I log in from another country when I travel?", "can my card be used abroad?", "my transfer didn't send",
];

describe.each(["en", "es"] as const)("urgent phrasings (%s)", (lang) => {
  test.each(URGENT[lang])("%s -> urgent", (subject) => {
    const r = classify({ subject, body: "", category: "general_question", priority: "low" });
    expect(r.priority).toBe("urgent");
    expect(r.needsHuman).toBe(true);
  });
});

test.each([
  ["me suplantaron", "account_access", "takeover"],
  ["someone withdrew $300", "charge_dispute", "unrecognized_charge"],
  ["my SIM was swapped and now I can't get codes", "account_access", "takeover"],
  ["mi cuenta tiene un inicio de sesión desde otro país", "account_access", "takeover"],
  ["dejé mi tarjeta en el cajero", "card_lost_stolen", "card_lost_stolen"],
])("round 2 family: %s -> %s (%s)", (subject, category, rule) => {
  const r = classify({ subject, body: "", category: "", priority: "low" });
  expect([r.category, r.priority, r.urgentRule]).toEqual([category, "urgent", rule]);
});

test("takeover is checked before charges: an unknown login is account access", () => {
  const r = classify({ subject: "there's a login I don't recognize", body: "", category: "", priority: "low" });
  expect([r.category, r.priority, r.urgentRule]).toEqual(["account_access", "urgent", "takeover"]);
});

test.each(INNOCENT)("%s -> not urgent", (subject) => {
  expect(classify({ subject, body: "", category: "", priority: "normal" }).priority).not.toBe("urgent");
});

describe("posted to Slack with SLACK_MIN_PRIORITY=urgent and helpdesk priority low", () => {
  let rig: Rig;
  beforeAll(async () => { rig = await startRig({ minPriority: "urgent" }); });
  afterAll(async () => { await rig.close(); });

  test("every urgent phrasing posts once, with the human reminder", async () => {
    const all = [...URGENT.en, ...URGENT.es];
    for (const subject of all) {
      await rig.send(ticketEvent({ subject, priority: "low", category: "general_question" }));
    }
    expect(rig.sinks.messages.length).toBe(all.length);
    for (const m of rig.sinks.messages) {
      expect(m.text).toMatch(/^\*URGENT \|/);
      expect(m.text).toContain("A human handles this now.");
    }
  });

  test("a high-priority, non-urgent ticket doesn't post at this setting", async () => {
    const before = rig.sinks.messages.length;
    await rig.send(ticketEvent({ subject: "Dispute a charge", priority: "high", category: "charge_dispute" }));
    expect(rig.sinks.messages.length).toBe(before);
  });
});
