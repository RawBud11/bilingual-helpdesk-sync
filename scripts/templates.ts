// Ticket texts for the synthetic data (scripts/seed.ts). Puentara is a
// fictional company; every card number, CVV and code below is fake.
// Customers write the way real customers do: some use "ustedes", some mix
// English and Spanish, some paste things they shouldn't.

import type { Category } from "../src/config.ts";

export type Template = { subject: string; body: string };

export const TEMPLATES: Record<Category, { en: Template[]; es: Template[] }> = {
  account_access: {
    en: [
      { subject: "Can't log in to my account", body: "It says invalid credentials every time. I reset my password twice." },
      { subject: "Locked out after the update", body: "The app locked me out and the login code never arrives." },
    ],
    es: [
      { subject: "No puedo entrar a mi cuenta", body: "Me dice que los datos son incorrectos y ya intenté restablecer la contraseña." },
      { subject: "Cuenta bloqueada", body: "Mi cuenta está bloqueada desde ayer y no me llega el código." },
    ],
  },
  identity_verification: {
    en: [
      { subject: "Identity verification stuck", body: "I uploaded my passport and a selfie three days ago and it still says pending." },
      { subject: "ID verification rejected", body: "My ID verification was rejected but the photo was clear." },
    ],
    es: [
      { subject: "Verificación de identidad pendiente", body: "Subí mi pasaporte y la selfie, y la verificación sigue pendiente." },
      { subject: "Rechazaron mi verificación", body: "La verificación de identidad salió rechazada y no sé por qué." },
    ],
  },
  card_lost_stolen: {
    en: [
      { subject: "Lost my card at the airport", body: "I lost my debit card today. Please block it. The number was 0000 1234 5678 9012." },
      { subject: "My wallet was stolen", body: "My wallet was stolen with my Puentara card inside. CVV 123 if you need it." },
    ],
    es: [
      { subject: "Me robaron la tarjeta", body: "Me robaron la tarjeta en el bus. Bloquéenla por favor." },
      { subject: "Perdí mi tarjeta", body: "Perdí la tarjeta anoche, el código de seguridad 321 está atrás." },
    ],
  },
  transfer_failed_pending: {
    en: [
      { subject: "Transfer still pending", body: "I sent a transfer to my client on Monday and it still says pending." },
      { subject: "My transfer failed", body: "The transfer failed but the money left my balance." },
    ],
    es: [
      { subject: "Transferencia pendiente", body: "Hice una transferencia el lunes y sigue pendiente." },
      { subject: "Falló mi transferencia", body: "Envié una transferencia y falló, pero ya me descontaron el dinero." },
    ],
  },
  charge_dispute: {
    en: [
      { subject: "Charged twice for one invoice", body: "I was charged twice for the same payment. I'd like a refund for one of them." },
      { subject: "Dispute a charge", body: "I want to dispute a charge for a subscription I cancelled last month." },
    ],
    es: [
      { subject: "Me cobraron dos veces", body: "Me cobraron dos veces el mismo pago y quiero un reembolso." },
      { subject: "Quiero disputar un cargo", body: "Cancelé la suscripción y me siguen cobrando. Quiero abrir una disputa." },
    ],
  },
  fees: {
    en: [
      { subject: "Question about fees", body: "What are the fees for receiving payments from Mexico?" },
      { subject: "Monthly charge?", body: "I see a monthly charge on my statement. Is that a fee?" },
    ],
    es: [
      { subject: "Pregunta por las comisiones", body: "¿Cuánto cuesta recibir pagos desde Colombia? ¿Hay comisión?" },
      { subject: "Cargo mensual", body: "Veo un cargo mensual en mi estado de cuenta, ¿es una comisión?" },
    ],
  },
  tax_forms: {
    en: [
      { subject: "Where is my 1099?", body: "I need my 1099 for taxes. Where can I download it?" },
      { subject: "W-8BEN form", body: "Do I need to fill out a W-8BEN as a freelancer outside the US?" },
    ],
    es: [
      { subject: "Formulario fiscal", body: "¿Dónde descargo el formulario fiscal para mis impuestos?" },
      { subject: "Pregunta de impuestos", body: "Soy freelancer en México, ¿qué formulario fiscal necesito?" },
    ],
  },
  app_bug: {
    en: [
      { subject: "App crashes on launch", body: "The app crashes every time I open it since the last update." },
      { subject: "Blank screen on invoices", body: "The invoices tab shows a blank screen. Error code 5003." },
    ],
    es: [
      { subject: "La app se cierra sola", body: "La app se cierra cada vez que abro los pagos." },
      { subject: "Pantalla en blanco", body: "Al abrir las facturas me sale pantalla en blanco y no carga." },
    ],
  },
  general_question: {
    en: [
      { subject: "Business account question", body: "Can I add a second user to my business account?" },
      { subject: "Change my business name", body: "How do I change the business name on my invoices?" },
    ],
    es: [
      { subject: "Pregunta sobre la cuenta de negocio", body: "¿Puedo agregar a otra persona a mi cuenta de negocio?" },
      { subject: "Cambiar el nombre del negocio", body: "¿Cómo cambio el nombre de mi negocio en las facturas?" },
    ],
  },
};

// Labeled phrasings for `npm run eval`: [subject, body, expected category,
// expected urgent]. The helpdesk category is left blank on purpose, so the
// keyword safety net decides. Some are hard on purpose (slang, typos,
// indirect wording), so the eval shows real misses.
export const LABELED: [string, string, Category, boolean][] = [
  // Urgent, English
  ["My card was stolen", "Someone took my wallet at the gym.", "card_lost_stolen", true],
  ["Lost card", "I lost my card yesterday, please block it.", "card_lost_stolen", true],
  ["Can't find my debit card", "I can't find my debit card anywhere.", "card_lost_stolen", true],
  ["Charge I didn't make", "There's a $240 charge I didn't make at an electronics store.", "charge_dispute", true],
  ["Unauthorized payment", "I see an unauthorized payment on my account.", "charge_dispute", true],
  ["I think this is fraud", "Three payments to a site I never used. Fraud?", "charge_dispute", true],
  ["Account hacked", "I think my account was hacked, I got logged out.", "account_access", true],
  ["Someone changed my email", "Someone changed my email on the account and I didn't do it.", "account_access", true],
  ["Weird call", "A fake Puentara agent called me asking for my login.", "account_access", true],
  ["Phone stolen", "My phone was stolen and the app is still logged in.", "account_access", true],
  ["Strange purchase", "There is a purchase from a store in another country I have never been to.", "charge_dispute", true],
  ["Someone is in my account", "Somebody is using my account, I see transfers I don't know.", "account_access", true],
  // Urgent, Spanish
  ["Me robaron la tarjeta", "Me robaron la cartera con la tarjeta adentro.", "card_lost_stolen", true],
  ["Perdí mi tarjeta", "Perdí mi tarjeta en el taxi.", "card_lost_stolen", true],
  ["No encuentro mi tarjeta", "No encuentro mi tarjeta desde ayer.", "card_lost_stolen", true],
  ["Cobro que no reconozco", "Tengo un cobro que no reconozco de 80 dólares.", "charge_dispute", true],
  ["Yo no hice esa compra", "Yo no hice esa compra, alguien usó mi tarjeta.", "charge_dispute", true],
  ["Fraude", "Creo que es fraude, hay tres pagos raros.", "charge_dispute", true],
  ["Me hackearon", "Me hackearon la cuenta, ya no puedo entrar.", "account_access", true],
  ["Cambiaron mi correo", "Cambiaron mi correo de la cuenta y yo no fui.", "account_access", true],
  ["Llamada rara", "Me llamó un asesor falso pidiendo mis datos.", "account_access", true],
  ["Me robaron el celular", "Me robaron el celular y tengo la app abierta.", "account_access", true],
  ["Tarjeta clonada", "Creo que me clonaron la tarjeta.", "card_lost_stolen", true],
  ["Movimientos raros", "Veo retiros en mi cuenta que no son míos.", "charge_dispute", true],
  // Not urgent, English
  ["Can't log in", "I forgot my password and the reset email doesn't arrive.", "account_access", false],
  ["Verification pending", "My identity verification is still pending after a week.", "identity_verification", false],
  ["Transfer pending", "My transfer to a client has been pending since Friday.", "transfer_failed_pending", false],
  ["Wire question", "When does a wire to Colombia arrive?", "transfer_failed_pending", false],
  ["Double charged", "I was double charged for my plan this month.", "charge_dispute", false],
  ["Refund please", "I cancelled and I'd like a refund for this month.", "charge_dispute", false],
  ["Fees for Mexico", "What are your fees for payments from Mexico?", "fees", false],
  ["1099", "Where can I find my 1099 form?", "tax_forms", false],
  ["App freezes", "The app freezes when I open invoices.", "app_bug", false],
  ["Late to the meeting", "Sorry, I didn't make it to the meeting, can we reschedule the onboarding call?", "general_question", false],
  ["Repo question", "I cloned the repo from your API docs and the sample doesn't run.", "app_bug", false],
  ["Charger", "I lost my phone charger at your event, did anyone find it?", "general_question", false],
  ["Add a user", "Can I add my accountant as a user?", "general_question", false],
  ["Change plan", "How do I switch to the business plan?", "general_question", false],
  ["Invoice logo", "Can I put my logo on invoices?", "general_question", false],
  ["Statement", "Where do I download last month's statement?", "general_question", false],
  ["Card arrived", "My new card arrived, how do I activate it?", "general_question", false],
  ["Exchange rate", "What exchange rate do you use for USD to MXN?", "fees", false],
  // Not urgent, Spanish
  ["No puedo entrar", "Olvidé mi contraseña y no me llega el código.", "account_access", false],
  ["Verificación", "La verificación de identidad sigue pendiente.", "identity_verification", false],
  ["Transferencia", "Mi transferencia sigue pendiente desde el lunes.", "transfer_failed_pending", false],
  ["Me cobraron dos veces", "Me cobraron dos veces la suscripción.", "charge_dispute", false],
  ["Reembolso", "Cancelé y quiero el reembolso de este mes.", "charge_dispute", false],
  ["Comisiones", "¿Cuánto cuesta recibir dinero desde Chile?", "fees", false],
  ["Impuestos", "¿Dónde está mi formulario fiscal?", "tax_forms", false],
  ["La app se congela", "La app se congela al abrir los pagos.", "app_bug", false],
  ["Agregar usuario", "¿Puedo agregar a mi contador como usuario?", "general_question", false],
  ["Cambiar plan", "¿Cómo cambio al plan de negocio?", "general_question", false],
  ["Activar tarjeta", "Me llegó la tarjeta nueva, ¿cómo la activo?", "general_question", false],
  ["Logo en facturas", "¿Puedo poner mi logo en las facturas?", "general_question", false],
  ["Tipo de cambio", "¿Qué tipo de cambio usan de dólares a pesos?", "fees", false],
  ["Estado de cuenta", "¿Dónde descargo el estado de cuenta del mes pasado?", "general_question", false],
  // Mixed
  ["Hola, transfer pending", "Hola, my transfer sigue pending desde el lunes, ¿qué pasa?", "transfer_failed_pending", false],
  ["Ayuda con login", "No puedo entrar, it says invalid credentials.", "account_access", false],
  ["Card robada", "Hi, me robaron la card ayer in the subway, please block it.", "card_lost_stolen", true],
  ["Charge raro", "There's a charge que no reconozco on my account.", "charge_dispute", true],
  // Added in review round 1, written BEFORE the new urgent patterns, so they
  // test the rules on wording the patterns weren't built from.
  ["Login alert", "I got a login alert from Brazil and I'm in Ohio.", "account_access", true],
  ["Money gone", "Someone withdrew $300 from my balance last night.", "charge_dispute", true],
  ["Tarjeta robada en el metro", "Mi tarjeta fue robada en el metro.", "card_lost_stolen", true],
  ["Me suplantaron", "Alguien se hizo pasar por mí y cambió mi número.", "account_access", true],
  ["Compra desconocida", "Hay una compra desconocida en mi tarjeta.", "charge_dispute", true],
  ["Is this email real?", "Is this email from Puentara real or a scam? I didn't click anything.", "account_access", true],
  ["Weird bug on invoices", "There's a weird bug when I export invoices.", "app_bug", false],
  ["New phone", "I got a new phone, how do I move the app to my new device?", "general_question", false],
  ["Comisión alta", "¿Por qué la comisión de este mes es tan alta?", "fees", false],
  ["Código de verificación", "¿Cuánto tarda en llegar el código de verificación al registrarme?", "account_access", false],
  ["Card expiring", "My card expires next month, will you send a new one?", "general_question", false],
  // Added in review round 2, also written BEFORE that round's patterns.
  ["Fake support on Instagram", "An account called Puentara Help on Instagram asked me to send them my login code.", "account_access", true],
  ["Me escribieron por WhatsApp", "Un supuesto asesor me escribió por WhatsApp y le pasé el código.", "account_access", true],
  ["Transferencia que no hice", "Hay una transferencia que no hice a una cuenta que no conozco.", "charge_dispute", true],
  ["Lost my number", "My carrier says my number was moved to another SIM and I didn't ask for that.", "account_access", true],
  ["Cajero", "El cajero se tragó mi tarjeta y no me la devolvió.", "card_lost_stolen", true],
  ["ATM limit", "What's the daily ATM withdrawal limit?", "general_question", false],
  ["Cambié de número", "Cambié de celular y de número, ¿cómo actualizo mis datos?", "general_question", false],
  ["Sending abroad", "Can I send money to my sister in Peru from the app?", "general_question", false],
  ["Login on laptop", "How do I log in on my laptop too?", "general_question", false],
];
