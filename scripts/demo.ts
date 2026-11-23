// The 60-second demo: npm run demo   (Spanish: npm run demo -- --lang es)
//
// Starts the real sync server, mock Slack and mock Sheets on 127.0.0.1
// (random free ports), then a mock helpdesk plays data/demo_scenario.json:
// normal tickets, a duplicate redelivery, unsigned / stale / tampered
// requests and one Slack 429. Every line printed comes from this run.
// No .env is read and nothing leaves this computer.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import {
  DEMO_SHEETS_SECRET, DEMO_TICKET_URL_TEMPLATE, DEMO_WEBHOOK_SECRET, type Config, type OutputLang,
} from "../src/config.ts";
import { StateStore } from "../src/dedupe.ts";
import { createPipeline, type Stats } from "../src/pipeline.ts";
import { WEBHOOK_PATH, createServer, listen } from "../src/server.ts";
import { t } from "../src/strings.ts";
import { sendEvent, type Attack } from "../mock/helpdesk.ts";
import { startSinks } from "../mock/sinks.ts";

type Step = { send: Record<string, string>; attack?: Attack; slack_429?: boolean; times?: number };

export type DemoResult = { stats: Stats; slackMessages: string[]; sheetRows: unknown[][] };

export async function runDemo(lang: OutputLang, outputDir: string, print: (line: string) => void): Promise<DemoResult> {
  // Start clean, so the files and counts are from this run only.
  const stateDir = path.join(outputDir, "demo-state");
  for (const name of ["slack.jsonl", "sheet.csv", "failed.jsonl"]) fs.rmSync(path.join(outputDir, name), { force: true });
  fs.rmSync(stateDir, { recursive: true, force: true });

  const sinks = await startSinks({ outputDir, sheetsSecret: DEMO_SHEETS_SECRET });
  const config: Config = {
    mode: "demo", auth: "hmac", webhookSecret: DEMO_WEBHOOK_SECRET,
    slackUrl: sinks.slackUrl, slackMinPriority: "high",
    sheetsUrl: sinks.sheetsUrl, sheetsSecret: DEMO_SHEETS_SECRET,
    ticketUrlTemplate: DEMO_TICKET_URL_TEMPLATE, lang, host: "127.0.0.1", port: 0, stateDir, outputDir,
  };
  const store = new StateStore(path.join(stateDir, "seen.json"));
  const pipeline = createPipeline({ config, store, log: (line) => print("  " + line) });
  const server = createServer(pipeline, lang);
  const base = await listen(server, "127.0.0.1", 0);
  const url = base + WEBHOOK_PATH;
  const steps: Step[] = JSON.parse(fs.readFileSync("data/demo_scenario.json", { encoding: "utf-8" }));
  const deliveries = steps.reduce((n, s) => n + (s.times || 1), 0);

  try {
    print(t(lang, "demo.title"));
    print(t(lang, "server.demo_mode"));
    print(t(lang, "server.listening", { host: "127.0.0.1", port: new URL(base).port }));
    print(t(lang, "server.mock_slack", { url: sinks.slackUrl }));
    print(t(lang, "server.mock_sheets", { url: sinks.sheetsUrl }));
    print(t(lang, "demo.helpdesk", { count: deliveries }));
    print("");
    for (const step of steps) {
      if (step.slack_429) {
        sinks.rateLimitNextPost();
        print("  > " + t(lang, "demo.step.slack_429"));
      }
      for (let i = 0; i < (step.times || 1); i++) {
        await sendEvent(url, step.send, { secret: DEMO_WEBHOOK_SECRET, attack: step.attack });
        await pipeline.idle(); // one at a time, so the lines read in order
      }
    }

    const s = pipeline.stats;
    print("");
    print(t(lang, "demo.summary"));
    print("  " + t(lang, "demo.received", { count: s.received }));
    print("  " + t(lang, "demo.accepted", { count: s.accepted }));
    print("  " + t(lang, "demo.rejected", { count: s.rejected }));
    print("  " + t(lang, "demo.duplicates", { count: s.duplicates }));
    print("  " + t(lang, "demo.slack_posts", { count: s.slackPosts }));
    print("  " + t(lang, "demo.sheet_rows", {
      rows: Math.max(sinks.sheet.values().length - 1, 0), inserted: s.sheetInserted, updated: s.sheetUpdated,
    }));
    print("  " + t(lang, "demo.failed", { count: s.failed }));
    print("");
    print(t(lang, "demo.slack_messages"));
    for (const message of sinks.messages) {
      print("");
      for (const line of message.text.split("\n")) print("  | " + line);
    }
    print("");
    print(t(lang, "demo.files", {
      sheet: sinks.sheetFile.replace(/\\/g, "/"), slack: sinks.slackFile.replace(/\\/g, "/"),
    }));
    print(t(lang, "demo.next"));
    return { stats: { ...s }, slackMessages: sinks.messages.map((m) => m.text), sheetRows: sinks.sheet.values() };
  } finally {
    await new Promise<void>((resolve) => { server.close(() => resolve()); server.closeAllConnections(); });
    await sinks.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const lang: OutputLang = args.includes("--lang") && args[args.indexOf("--lang") + 1] === "es" ? "es" : "en";
  runDemo(lang, "output", (line) => console.log(line)).catch((err) => {
    console.error(`Demo failed: ${err instanceof Error ? err.message : err}. Run npm ci, then try again.`);
    process.exit(1);
  });
}
