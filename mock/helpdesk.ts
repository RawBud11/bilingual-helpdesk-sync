// A pretend helpdesk: signs ticket events the way Zendesk does and POSTs
// them to the sync server. Used by the demo, the tests and this CLI:
//
//   npm run send -- --url http://127.0.0.1:8787/webhooks/helpdesk data/events.json
//
// The CLI signs with WEBHOOK_SECRET from .env, or the demo secret when there
// is none (matches `npm run serve` in demo mode). With WEBHOOK_AUTH=token it
// sends the secret in the X-Webhook-Token header instead.
// It can also send attacks on purpose (unsigned, stale, tampered...) so the
// demo shows the server refusing them.
import fs from "node:fs";
import { pathToFileURL } from "node:url";
import { DEMO_WEBHOOK_SECRET } from "../src/config.ts";
import { SIGNATURE_HEADER, TIMESTAMP_HEADER, TOKEN_HEADER, sign } from "../src/verify.ts";

export type Attack = "unsigned" | "stale" | "future" | "tampered" | "wrong_secret";

export type SendOptions = {
  secret: string;
  auth?: "hmac" | "token";
  attack?: Attack;
  nowMs?: number;
};

export function signedHeaders(body: string, secret: string, nowMs: number): Record<string, string> {
  const timestamp = new Date(nowMs).toISOString();
  return { [SIGNATURE_HEADER]: sign(secret, timestamp, body), [TIMESTAMP_HEADER]: timestamp };
}

export async function sendEvent(url: string, event: unknown, options: SendOptions): Promise<{ status: number; body: string }> {
  let body = JSON.stringify(event);
  const now = options.nowMs ?? Date.now();
  let headers: Record<string, string> = { "content-type": "application/json; charset=utf-8" };
  if (options.auth === "token") {
    if (options.attack !== "unsigned") headers[TOKEN_HEADER] = options.secret;
  } else if (options.attack !== "unsigned") {
    const signAt = options.attack === "stale" ? now - 10 * 60_000 : options.attack === "future" ? now + 5 * 60_000 : now;
    const secret = options.attack === "wrong_secret" ? options.secret + "-wrong" : options.secret;
    headers = { ...headers, ...signedHeaders(body, secret, signAt) };
    // Change the body after signing, like someone editing it in transit.
    if (options.attack === "tampered") body = body.replace(/"priority":"[a-z]*"/, '"priority":"low"') + " ";
  }
  const res = await fetch(url, { method: "POST", headers, body, signal: AbortSignal.timeout(10_000) });
  return { status: res.status, body: await res.text() };
}

async function main(): Promise<void> {
  if (fs.existsSync(".env")) process.loadEnvFile(".env");
  const args = process.argv.slice(2);
  const urlAt = args.indexOf("--url");
  const url = urlAt >= 0 ? args[urlAt + 1] : "http://127.0.0.1:8787/webhooks/helpdesk";
  const file = args.filter((a, i) => !a.startsWith("--") && i !== urlAt + 1)[0] || "data/events.json";
  const secret = (process.env.WEBHOOK_SECRET || "").trim() || DEMO_WEBHOOK_SECRET;
  const auth = process.env.WEBHOOK_AUTH === "token" ? "token" : "hmac";

  let events: { ticket_id?: string; event?: string }[];
  try {
    events = JSON.parse(fs.readFileSync(file, { encoding: "utf-8" }));
  } catch {
    console.error(`Could not read ${file}. Pass a JSON file with a list of events (see data/events.json).`);
    process.exit(1);
  }
  console.log(`Sending ${events.length} events to ${url} (${auth}${secret === DEMO_WEBHOOK_SECRET ? ", demo secret" : ""})`);
  for (const event of events) {
    try {
      const res = await sendEvent(url, event, { secret, auth });
      console.log(`${event.ticket_id}  ${event.event}  -> ${res.status} ${res.body}`);
    } catch {
      console.error(`Could not reach ${url}. Start the server first (npm run serve) or check the --url value.`);
      process.exit(1);
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
