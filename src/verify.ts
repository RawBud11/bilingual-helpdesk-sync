// Is this webhook really from our helpdesk? Two modes:
//
// hmac (default): the Zendesk scheme. The helpdesk sends
//   X-Zendesk-Webhook-Signature           = base64(HMAC-SHA256(secret, timestamp + raw body))
//   X-Zendesk-Webhook-Signature-Timestamp = when it signed (ISO 8601)
// We recompute the signature over the exact bytes we received and compare.
// The timestamp is inside the signature, so it can't be changed, and an old
// request (more than 5 minutes) is refused: a recorded request can't be
// replayed later. Inside the 5 minutes, the idempotency key stops replays.
//
// token: for helpdesks that don't sign (see NOTES/README for Freshdesk). The
// shared secret travels in the X-Webhook-Token header. Anyone who sees one
// request can replay it, so use it only over HTTPS.
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { MAX_AGE_MS, MAX_FUTURE_MS } from "./config.ts";

export const SIGNATURE_HEADER = "x-zendesk-webhook-signature";
export const TIMESTAMP_HEADER = "x-zendesk-webhook-signature-timestamp";
export const TOKEN_HEADER = "x-webhook-token";

export type RejectReason =
  "unsigned" | "bad_signature" | "stale" | "future" | "bad_timestamp" | "bad_token";
export type VerifyResult = { ok: true } | { ok: false; reason: RejectReason };

type Headers = Record<string, string | string[] | undefined>;

function header(headers: Headers, name: string): string {
  const value = headers[name];
  return (Array.isArray(value) ? value[0] : value || "").trim();
}

// Constant-time comparison: the time taken doesn't depend on how many
// characters match, so an attacker can't guess the signature byte by byte.
// Both sides are hashed first because timingSafeEqual needs equal lengths.
export function safeEqual(a: string, b: string): boolean {
  const ha = createHash("sha256").update(a, "utf8").digest();
  const hb = createHash("sha256").update(b, "utf8").digest();
  return timingSafeEqual(ha, hb);
}

export function sign(secret: string, timestamp: string, rawBody: Buffer | string): string {
  return createHmac("sha256", secret).update(timestamp).update(rawBody).digest("base64");
}

export function verifyHmac(rawBody: Buffer, headers: Headers, secret: string, nowMs: number): VerifyResult {
  const signature = header(headers, SIGNATURE_HEADER);
  const timestamp = header(headers, TIMESTAMP_HEADER);
  if (!signature || !timestamp) return { ok: false, reason: "unsigned" };
  // Only full ISO dates ("2026-11-23T14:00:00Z"): Date.parse("12345") would
  // happily read a bare number as a year.
  const signedAt = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(timestamp) ? Date.parse(timestamp) : NaN;
  if (Number.isNaN(signedAt)) return { ok: false, reason: "bad_timestamp" };
  // Signature first: an attacker must not learn anything about our clock
  // window from a request they couldn't sign.
  if (!safeEqual(signature, sign(secret, timestamp, rawBody))) return { ok: false, reason: "bad_signature" };
  if (nowMs - signedAt > MAX_AGE_MS) return { ok: false, reason: "stale" };
  if (signedAt - nowMs > MAX_FUTURE_MS) return { ok: false, reason: "future" };
  return { ok: true };
}

export function verifyToken(headers: Headers, secret: string): VerifyResult {
  const token = header(headers, TOKEN_HEADER);
  if (!token || !safeEqual(token, secret)) return { ok: false, reason: "bad_token" };
  return { ok: true };
}

export function verifyRequest(
  mode: "hmac" | "token", rawBody: Buffer, headers: Headers, secret: string, nowMs: number,
): VerifyResult {
  // An empty secret must never mean "accept everything".
  if (!secret) return { ok: false, reason: mode === "token" ? "bad_token" : "unsigned" };
  return mode === "token" ? verifyToken(headers, secret) : verifyHmac(rawBody, headers, secret, nowMs);
}
