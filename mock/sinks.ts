// Local stand-ins for Slack and the Google Sheets web app, for demo mode and
// tests. Nothing here talks to the internet: both listen on 127.0.0.1.
//
// Mock Slack: answers like an incoming webhook ("ok"), records each message
// in output/slack.jsonl, and can answer 429 with Retry-After: 1 on request.
// Mock Sheets: runs the real apps-script/Code.gs against an in-memory sheet
// (see fake-apps-script.ts), answers with a 302 redirect and then the JSON on
// a GET, like Apps Script does, and writes the sheet to output/sheet.csv.
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { listen } from "../src/server.ts";
import { fakeAppsScript } from "./fake-apps-script.ts";

export type SinkOptions = { outputDir: string; sheetsSecret: string };

function readAll(req: http.IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf-8")));
    req.on("error", reject);
  });
}

function csvCell(value: unknown): string {
  const text = String(value == null ? "" : value);
  return /[",\n\r]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
}

// The byte-order mark lets Excel on Windows show accents and ñ correctly.
export function toCsv(rows: unknown[][]): string {
  return "﻿" + rows.map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

export async function startSinks(options: SinkOptions) {
  fs.mkdirSync(options.outputDir, { recursive: true });
  const slackFile = path.join(options.outputDir, "slack.jsonl");
  const sheetFile = path.join(options.outputDir, "sheet.csv");
  const messages: { text: string }[] = [];
  let rateLimitNext = 0;     // how many upcoming posts get a 429
  let failNext: number[] = []; // status codes to answer with, in order (tests)

  const slackServer = http.createServer(async (req, res) => {
    const body = await readAll(req);
    if (req.method !== "POST") { res.writeHead(405); res.end(); return; }
    if (rateLimitNext > 0) {
      rateLimitNext--;
      res.writeHead(429, { "retry-after": "1", "content-type": "text/plain" });
      res.end("rate_limited");
      return;
    }
    const forced = failNext.shift();
    if (forced) { res.writeHead(forced, { "content-type": "text/plain" }); res.end("error"); return; }
    let payload: { text?: unknown };
    try { payload = JSON.parse(body); } catch { payload = {}; }
    if (typeof payload.text !== "string" || !payload.text) {
      res.writeHead(400, { "content-type": "text/plain" });
      res.end("invalid_payload");
      return;
    }
    messages.push({ text: payload.text });
    fs.appendFileSync(slackFile, JSON.stringify({ text: payload.text }) + "\n", { encoding: "utf-8" });
    res.writeHead(200, { "content-type": "text/plain" });
    res.end("ok");
  });

  const sheet = fakeAppsScript({ secret: options.sheetsSecret });
  const answers = new Map<string, string>();
  const sheetsServer = http.createServer(async (req, res) => {
    const body = await readAll(req);
    const url = new URL(req.url || "/", "http://localhost");
    if (req.method === "POST" && url.pathname === "/macros/s/demo/exec") {
      const answer = JSON.stringify(sheet.post(body));
      fs.writeFileSync(sheetFile, toCsv(sheet.values()), { encoding: "utf-8" });
      const id = randomUUID();
      answers.set(id, answer);
      res.writeHead(302, { location: `/macros/echo?id=${id}` });
      res.end();
      return;
    }
    if (req.method === "GET" && url.pathname === "/macros/echo" && answers.has(url.searchParams.get("id") || "")) {
      const id = url.searchParams.get("id") || "";
      res.writeHead(200, { "content-type": "application/json; charset=utf-8" });
      res.end(answers.get(id));
      answers.delete(id);
      return;
    }
    res.writeHead(404);
    res.end();
  });

  const slackBase = await listen(slackServer, "127.0.0.1", 0);
  const sheetsBase = await listen(sheetsServer, "127.0.0.1", 0);
  const close = (server: http.Server) => new Promise<void>((resolve) => {
    server.close(() => resolve());
    server.closeAllConnections();
  });

  return {
    slackUrl: `${slackBase}/services/demo`,
    sheetsUrl: `${sheetsBase}/macros/s/demo/exec`,
    messages,
    sheet,
    slackFile,
    sheetFile,
    rateLimitNextPost: (count = 1) => { rateLimitNext += count; },
    failNextPosts: (statuses: number[]) => { failNext = failNext.concat(statuses); },
    close: async () => { await Promise.all([close(slackServer), close(sheetsServer)]); },
  };
}

export type Sinks = Awaited<ReturnType<typeof startSinks>>;
