// Shared test setup: a config, a ticket event, and a full local rig (sync
// server + mock Slack + mock Sheets running the real Code.gs) on 127.0.0.1.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Config, OutputLang, Priority } from "../src/config.ts";
import { StateStore } from "../src/dedupe.ts";
import type { FetchFn, SleepFn } from "../src/http.ts";
import { createPipeline } from "../src/pipeline.ts";
import { WEBHOOK_PATH, createServer, listen } from "../src/server.ts";
import { sendEvent, type Attack } from "../mock/helpdesk.ts";
import { startSinks } from "../mock/sinks.ts";

export const SECRET = "test-webhook-secret-123456";
export const SHEETS_SECRET = "test-sheets-secret";

export function tempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "hds-test-"));
}

export function testConfig(overrides: Partial<Config> = {}): Config {
  const dir = tempDir();
  return {
    mode: "demo", auth: "hmac", webhookSecret: SECRET, slackUrl: "http://127.0.0.1:9/slack",
    slackMinPriority: "high", sheetsUrl: "http://127.0.0.1:9/sheets", sheetsSecret: SHEETS_SECRET,
    ticketUrlTemplate: "https://puentara-demo.example/tickets/{id}", lang: "en", host: "127.0.0.1", port: 0,
    stateDir: path.join(dir, "state"), outputDir: path.join(dir, "output"),
    ...overrides,
  };
}

let nextId = 5000;
export function ticketEvent(fields: Record<string, string> = {}): Record<string, string> {
  const id = fields.ticket_id || `PT-${nextId++}`;
  return {
    event: "created", ticket_id: id, created_at: "2026-11-23T14:00:00Z", updated_at: "2026-11-23T14:00:00Z",
    status: "new", customer_id: "CUS-0042", channel: "email", priority: "normal", category: "",
    subject: "Question", description: "Hello", ...fields,
  };
}

export type RigOptions = {
  lang?: OutputLang;
  minPriority?: Priority;
  sleep?: SleepFn;
  fetchFn?: FetchFn;
  log?: (line: string) => void;
  stateDir?: string;
};

export async function startRig(options: RigOptions = {}) {
  const dir = tempDir();
  const outputDir = path.join(dir, "output");
  const sinks = await startSinks({ outputDir, sheetsSecret: SHEETS_SECRET });
  const config = testConfig({
    slackUrl: sinks.slackUrl, sheetsUrl: sinks.sheetsUrl, lang: options.lang || "en",
    slackMinPriority: options.minPriority || "high", outputDir,
    stateDir: options.stateDir || path.join(dir, "state"),
  });
  const logs: string[] = [];
  const store = new StateStore(path.join(config.stateDir, "seen.json"));
  const pipeline = createPipeline({
    config, store, log: options.log || ((line) => logs.push(line)),
    sleep: options.sleep || (async () => {}), fetchFn: options.fetchFn,
  });
  const server = createServer(pipeline, config.lang);
  const url = (await listen(server, "127.0.0.1", 0)) + WEBHOOK_PATH;
  return {
    url, config, sinks, pipeline, store, logs, outputDir,
    async send(event: unknown, attack?: Attack) {
      const res = await sendEvent(url, event, { secret: SECRET, attack });
      await pipeline.idle();
      return res;
    },
    async close() {
      await new Promise<void>((resolve) => { server.close(() => resolve()); server.closeAllConnections(); });
      await sinks.close();
    },
  };
}

export type Rig = Awaited<ReturnType<typeof startRig>>;
