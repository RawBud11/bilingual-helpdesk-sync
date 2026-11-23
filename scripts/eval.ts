// npm run eval   (Spanish: npm run eval -- --lang es)
//
// How well do the keyword rules catch urgent tickets? Runs classify() on
// data/labeled_events.json (synthetic, labeled by hand) and compares with the
// expected labels. The helpdesk category is blank and the helpdesk priority is
// low or normal on purpose: only the rules can make a ticket urgent, which is
// the worst case (a helpdesk that sets categories does better).
// These are the only numbers the README may quote, and only as sample data.
import fs from "node:fs";
import { pathToFileURL } from "node:url";
import type { OutputLang } from "../src/config.ts";
import { classify } from "../src/classify.ts";
import { normalize } from "../src/normalize.ts";
import { t } from "../src/strings.ts";

type Labeled = Record<string, unknown> & { expected_category: string; expected_urgent: boolean };

export type EvalResult = {
  total: number;
  urgentTotal: number;
  urgentHit: number;
  falseAlarms: number;
  categoryHit: number;
  missed: string[];
  falseList: string[];
  categoryDiffs: string[];
};

export function evaluate(events: Labeled[]): EvalResult {
  const r: EvalResult = {
    total: 0, urgentTotal: 0, urgentHit: 0, falseAlarms: 0, categoryHit: 0, missed: [], falseList: [], categoryDiffs: [],
  };
  for (const item of events) {
    const n = normalize(item);
    if (!n.ok) throw new Error(`Bad labeled event: ${n.problems.join(", ")}`);
    const got = classify(n.ticket);
    const label = `${n.ticket.ticketId} "${n.ticket.subject}"`;
    const urgent = got.priority === "urgent";
    r.total++;
    if (item.expected_urgent) {
      r.urgentTotal++;
      if (urgent) r.urgentHit++;
      else r.missed.push(label);
    } else if (urgent) {
      r.falseAlarms++;
      r.falseList.push(label);
    }
    if (got.category === item.expected_category) r.categoryHit++;
    else r.categoryDiffs.push(`${label}: ${item.expected_category} -> ${got.category}`);
  }
  return r;
}

const pct = (a: number, b: number) => (b ? ((100 * a) / b).toFixed(1) + "%" : "-");

export function report(r: EvalResult, lang: OutputLang): string[] {
  const list = (items: string[]) => (items.length ? items.map((x) => "  " + x) : ["  " + t(lang, "eval.none")]);
  return [
    t(lang, "eval.title", { count: r.total }),
    t(lang, "eval.setup"),
    "",
    "  " + t(lang, "eval.recall", { hit: r.urgentHit, total: r.urgentTotal, pct: pct(r.urgentHit, r.urgentTotal) }),
    "  " + t(lang, "eval.false_alarms", { count: r.falseAlarms, total: r.total - r.urgentTotal }),
    "  " + t(lang, "eval.category", { hit: r.categoryHit, total: r.total, pct: pct(r.categoryHit, r.total) }),
    "",
    t(lang, "eval.missed"), ...list(r.missed),
    t(lang, "eval.false_list"), ...list(r.falseList),
    t(lang, "eval.category_list"), ...list(r.categoryDiffs),
  ];
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const lang: OutputLang = args.includes("--lang") && args[args.indexOf("--lang") + 1] === "es" ? "es" : "en";
  const events: Labeled[] = JSON.parse(fs.readFileSync("data/labeled_events.json", { encoding: "utf-8" }));
  for (const line of report(evaluate(events), lang)) console.log(line);
}
