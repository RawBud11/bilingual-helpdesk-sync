// Make the synthetic demo data:
//   data/events.json          ~40 webhook events for `npm run send`
//   data/labeled_events.json  80 labeled events for `npm run eval`
//   data/demo_scenario.json   the ordered script `npm run demo` plays
//   node scripts/seed.ts [--seed 9] [--out data]
// Same seed, same files, byte for byte (a test checks this).
// All data is synthetic. Ticket IDs PT-1001..., customers CUS-0001... only,
// no names or emails. Puentara is a fictional company.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { CATEGORIES, type Category } from "../src/config.ts";
import { LABELED, TEMPLATES } from "./templates.ts";

// mulberry32: a tiny seeded random generator, so the data repeats exactly.
// (Same generator as bilingual-lead-followup/scripts/seed.js.)
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let x = Math.imul(a ^ (a >>> 15), 1 | a);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

const BASE = Date.parse("2026-11-23T13:00:00Z");
const at = (minutes: number) => new Date(BASE + minutes * 60_000).toISOString().replace(".000Z", "Z");

type Event = Record<string, string>;

function event(id: number, kind: "created" | "updated", minute: number, fields: Partial<Event>): Event {
  return {
    event: kind,
    ticket_id: `PT-${id}`,
    created_at: at(minute),
    updated_at: at(minute),
    status: kind === "created" ? "new" : "open",
    customer_id: `CUS-${String(id - 1000).padStart(4, "0")}`,
    channel: "email",
    priority: "normal",
    category: "",
    subject: "",
    description: "",
    ...fields,
  };
}

export function makeEvents(seed: number): Event[] {
  const rand = mulberry32(seed);
  const pick = <T,>(list: readonly T[]): T => list[Math.floor(rand() * list.length)];
  const events: Event[] = [];
  let minute = 0;
  // 34 new tickets: every category in both languages, random details.
  for (let i = 0; i < 34; i++) {
    const category: Category = CATEGORIES[i % CATEGORIES.length];
    const lang = rand() < 0.5 ? "en" : "es";
    const text = pick(TEMPLATES[category][lang]);
    minute += 3 + Math.floor(rand() * 10);
    events.push(event(1001 + i, "created", minute, {
      subject: text.subject,
      description: text.body,
      // About a third arrive with no category, like a form field left empty.
      category: rand() < 0.35 ? "" : category,
      priority: pick(["low", "normal", "normal", "high"]),
      channel: pick(["email", "chat", "web"]),
    }));
  }
  // Fixed cases every run should show.
  minute += 5;
  events.push(event(1035, "created", minute, {
    subject: "Hola, my transfer sigue pending", description: "Hola, my transfer sigue pending desde el lunes, ¿qué pasa?",
    category: "transfer_failed_pending", priority: "normal", channel: "chat",
  }));
  events.push(event(1036, "created", minute + 1, {
    subject: "Dispute a charge", description: "I want to dispute a charge from last week.",
    category: "charge_dispute", priority: "low",
  }));
  events.push(event(1037, "created", minute + 2, {
    subject: "Question about my card", description: "How long does a replacement card take?",
    category: "general_question", priority: "normal",
  }));
  // Same ticket, raised to urgent on a later update: posts to Slack once.
  events.push({ ...event(1037, "updated", minute + 2, {
    subject: "Question about my card", description: "Update: I think my card was stolen, I can't find my wallet.",
    category: "general_question", priority: "normal",
  }), updated_at: at(minute + 9) });
  events.push({ ...event(1037, "updated", minute + 2, {
    subject: "Question about my card", description: "Still waiting, card stolen.",
    category: "general_question", priority: "urgent", status: "pending",
  }), updated_at: at(minute + 15) });
  events.push(event(1038, "created", minute + 4, {
    subject: "Code 482913 not working", description: "My one-time code is 482913 and my password is Sunflower2024 but I can't log in.",
    category: "account_access", priority: "normal",
  }));
  return events;
}

export function makeLabeled(): object[] {
  return LABELED.map(([subject, description, expected, urgent], i) => ({
    ...event(2001 + i, "created", i, { subject, description, priority: i % 2 ? "low" : "normal" }),
    expected_category: expected,
    expected_urgent: urgent,
  }));
}

// The demo script. Each step sends one event; "attack" makes the mock
// helpdesk send it wrong on purpose, "slack_429" makes mock Slack answer 429
// once first, "times" sends the same event again (a helpdesk redelivery).
export function makeScenario(): object[] {
  const e = (id: number, kind: "created" | "updated", minute: number, fields: Partial<Event>) =>
    event(id, kind, minute, fields);
  const fees = e(1101, "created", 0, { subject: "Question about fees", description: "What are the fees for receiving payments from Mexico?", category: "fees" });
  const stolen = e(1102, "created", 2, {
    subject: "Me robaron la tarjeta 0000 1234 5678 9012, bloquéenla ya",
    description: "Me robaron la cartera en el bus. CVV 123. Por favor bloqueen la tarjeta.",
    priority: "low", channel: "chat",
  });
  const dispute = e(1103, "created", 4, {
    subject: "Charged twice for one invoice", description: "I was charged twice and want one refunded.",
    category: "charge_dispute", priority: "low",
  });
  const spanglish = e(1105, "created", 6, {
    subject: "Hola, my transfer sigue pending", description: "Hola, my transfer sigue pending desde el lunes, ¿qué pasa?",
    category: "transfer_failed_pending", channel: "chat",
  });
  const takeover = e(1106, "created", 8, {
    subject: "Someone changed my email, code 482913 <!channel>",
    description: "Someone changed my email and I didn't do it. They asked me for a code I never asked for.",
    category: "account_access", priority: "high",
  });
  const tax = e(1107, "created", 10, {
    subject: "Formulario fiscal", description: "¿Dónde descargo el formulario fiscal para mis impuestos?", category: "tax_forms",
  });
  const bug = e(1108, "created", 12, {
    subject: "La app se cierra sola", description: "La app se cierra cada vez que abro los pagos.", category: "app_bug", priority: "low",
  });
  const update1 = { ...fees, event: "updated", status: "open", updated_at: at(14),
    description: "Update: never mind the fees, I think my card was stolen at the airport." };
  const update2 = { ...update1, status: "pending", updated_at: at(16), priority: "urgent" };
  return [
    { send: fees },
    { send: stolen },
    { send: dispute },
    { send: dispute, times: 2 },
    { send: e(1104, "created", 5, { subject: "Test", description: "Unsigned request" }), attack: "unsigned" },
    { send: spanglish },
    { send: e(1104, "created", 7, { subject: "Test", description: "Old request" }), attack: "stale" },
    { send: takeover, slack_429: true },
    { send: { ...tax, priority: "urgent" }, attack: "tampered" },
    { send: tax },
    { send: update1 },
    { send: update2 },
    { send: bug },
  ];
}

export function writeAll(seed: number, outDir: string): string[] {
  fs.mkdirSync(outDir, { recursive: true });
  const files: [string, unknown][] = [
    ["events.json", makeEvents(seed)],
    ["labeled_events.json", makeLabeled()],
    ["demo_scenario.json", makeScenario()],
  ];
  return files.map(([name, data]) => {
    const file = path.join(outDir, name);
    fs.writeFileSync(file, JSON.stringify(data, null, 2) + "\n", { encoding: "utf-8" });
    return file;
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const opt = (name: string, fallback: string) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
  const seed = Number(opt("--seed", "9"));
  for (const file of writeAll(seed, opt("--out", "data"))) console.log(`Wrote ${file.replace(/\\/g, "/")}`);
}
