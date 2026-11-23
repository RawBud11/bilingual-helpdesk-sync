// The HTTP server: POST /webhooks/helpdesk and GET /health. Node's built-in
// http module, no framework. Run it with `npm run serve`.
//
// With no .env (or no Slack and Sheets URLs) it starts in DEMO MODE: the
// mock Slack and mock Sheets from mock/sinks.ts run on local ports and the
// webhook secret is the demo one, so `npm run send` works with no setup.
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { ConfigError, MAX_BODY_BYTES, loadConfig, type Config } from "./config.ts";
import { StateStore } from "./dedupe.ts";
import { createPipeline, type Pipeline } from "./pipeline.ts";
import { t } from "./strings.ts";

export const WEBHOOK_PATH = "/webhooks/helpdesk";

function sendJson(res: http.ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
}

// Read the raw body, up to `limit` bytes. Raw bytes matter: the signature is
// computed over exactly what the helpdesk sent, before any JSON parsing.
// Past the limit we keep reading (and dropping) so the client gets a clean 413.
function readBody(req: http.IncomingMessage, limit: number): Promise<Buffer | null> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size <= limit) chunks.push(chunk);
    });
    req.on("end", () => resolve(size > limit ? null : Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

export function createServer(pipeline: Pipeline, lang: string): http.Server {
  return http.createServer(async (req, res) => {
    const url = new URL(req.url || "/", "http://localhost");
    if (url.pathname === "/health" && req.method === "GET") return sendJson(res, 200, { ok: true });
    if (url.pathname !== WEBHOOK_PATH) return sendJson(res, 404, { error: "not found" });
    if (req.method !== "POST") return sendJson(res, 405, { error: "use POST" });

    const declared = Number(req.headers["content-length"] || 0);
    if (declared > MAX_BODY_BYTES) {
      const reply = pipeline.rejectEarly(413, t(lang, "reject.too_large"));
      res.setHeader("connection", "close");
      return sendJson(res, reply.status, reply.body);
    }
    let body: Buffer | null;
    try {
      body = await readBody(req, MAX_BODY_BYTES);
    } catch {
      return sendJson(res, 400, { error: "could not read body" });
    }
    if (body === null) {
      const reply = pipeline.rejectEarly(413, t(lang, "reject.too_large"));
      return sendJson(res, reply.status, reply.body);
    }
    // accept() can only fail on our side (for example the state file can't be
    // saved). 500 tells the helpdesk to retry later; it's safe because the
    // event wasn't recorded as seen.
    try {
      const reply = pipeline.accept(body, req.headers);
      sendJson(res, reply.status, reply.body);
    } catch (err) {
      pipeline.internalError(err);
      sendJson(res, 500, { error: "internal error, retry later" });
    }
  });
}

export function listen(server: http.Server, host: string, port: number): Promise<string> {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => {
      const address = server.address() as AddressInfo;
      resolve(`http://${host}:${address.port}`);
    });
  });
}

async function main(): Promise<void> {
  // Optional .env: process.loadEnvFile is built into Node, no dotenv needed.
  if (fs.existsSync(".env")) process.loadEnvFile(".env");
  const lang = process.env.OUTPUT_LANGUAGE === "es" ? "es" : "en";
  let config: Config;
  try {
    config = loadConfig(process.env);
  } catch (err) {
    if (!(err instanceof ConfigError)) throw err;
    console.error(t(lang, "server.config_error", { message: err.message }));
    process.exit(1);
  }

  let stopMocks = async () => {};
  if (config.mode === "demo") {
    const { startSinks } = await import("../mock/sinks.ts");
    const sinks = await startSinks({ outputDir: config.outputDir, sheetsSecret: config.sheetsSecret });
    config = { ...config, slackUrl: sinks.slackUrl, sheetsUrl: sinks.sheetsUrl };
    stopMocks = sinks.close;
    console.log(t(lang, "server.demo_mode"));
    console.log(t(lang, "server.mock_slack", { url: sinks.slackUrl }));
    console.log(t(lang, "server.mock_sheets", { url: sinks.sheetsUrl }));
  } else {
    console.log(t(lang, "server.real_mode"));
  }

  const store = new StateStore(path.join(config.stateDir, "seen.json"));
  const pipeline = createPipeline({
    config, store, log: (line) => console.log(`${new Date().toISOString()}  ${line}`),
  });
  const server = createServer(pipeline, lang);
  try {
    await listen(server, config.host, config.port);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    console.error(code === "EADDRINUSE" ? t(lang, "server.port_in_use", { port: config.port }) : String(err));
    await stopMocks();
    process.exit(1);
  }
  const address = server.address() as AddressInfo;
  console.log(t(lang, config.auth === "token" ? "server.auth_token" : "server.auth_hmac"));
  console.log(t(lang, "server.listening", { host: config.host, port: address.port }));

  process.on("SIGINT", async () => {
    server.close();
    await pipeline.idle();
    await stopMocks();
    console.log(t(lang, "server.stopped"));
    process.exit(0);
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
