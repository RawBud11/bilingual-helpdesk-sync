// Signature checks: only requests signed with our secret, recently, with the
// exact body we received, get through. Token mode for helpdesks that don't sign.
import { createHmac } from "node:crypto";
import { describe, expect, test } from "vitest";
import {
  SIGNATURE_HEADER, TIMESTAMP_HEADER, TOKEN_HEADER, safeEqual, sign, verifyHmac, verifyRequest, verifyToken,
} from "../src/verify.ts";

const SECRET = "test-webhook-secret-123456";
const NOW = Date.parse("2026-11-23T14:00:00Z");
const BODY = Buffer.from('{"ticket_id":"PT-1001","event":"created","subject":"Hola, ¿qué tal?"}', "utf-8");

function headersFor(body: Buffer, at: number, secret = SECRET) {
  const ts = new Date(at).toISOString();
  return { [SIGNATURE_HEADER]: sign(secret, ts, body), [TIMESTAMP_HEADER]: ts };
}

describe("hmac (Zendesk scheme)", () => {
  test("the signature is base64 HMAC-SHA256 of timestamp + body", () => {
    const ts = "2026-11-23T14:00:00.000Z";
    const expected = createHmac("sha256", SECRET).update(ts + BODY.toString("utf-8")).digest("base64");
    expect(sign(SECRET, ts, BODY)).toBe(expected);
  });

  test("a valid request passes (accents in the body included)", () => {
    expect(verifyHmac(BODY, headersFor(BODY, NOW), SECRET, NOW)).toEqual({ ok: true });
  });

  test("4 minutes old or 30 seconds ahead still passes", () => {
    expect(verifyHmac(BODY, headersFor(BODY, NOW - 4 * 60_000), SECRET, NOW).ok).toBe(true);
    expect(verifyHmac(BODY, headersFor(BODY, NOW + 30_000), SECRET, NOW).ok).toBe(true);
  });

  test.each([
    ["missing signature", { [TIMESTAMP_HEADER]: new Date(NOW).toISOString() }, BODY, "unsigned"],
    ["missing timestamp", { [SIGNATURE_HEADER]: "abc" }, BODY, "unsigned"],
    ["no headers at all", {}, BODY, "unsigned"],
    ["wrong secret", headersFor(BODY, NOW, "another-secret-123456"), BODY, "bad_signature"],
    ["tampered body", headersFor(BODY, NOW), Buffer.from(BODY.toString().replace("PT-1001", "PT-9999")), "bad_signature"],
    ["one extra space", headersFor(BODY, NOW), Buffer.concat([BODY, Buffer.from(" ")]), "bad_signature"],
    ["stale (6 minutes old)", headersFor(BODY, NOW - 6 * 60_000), BODY, "stale"],
    ["future (2 minutes ahead)", headersFor(BODY, NOW + 2 * 60_000), BODY, "future"],
    ["unparseable timestamp", { [SIGNATURE_HEADER]: "abc", [TIMESTAMP_HEADER]: "yesterday" }, BODY, "bad_timestamp"],
    ["bare number timestamp", { [SIGNATURE_HEADER]: "abc", [TIMESTAMP_HEADER]: "12345" }, BODY, "bad_timestamp"],
  ])("%s -> rejected (%s)", (_name, headers, body, reason) => {
    expect(verifyHmac(body as Buffer, headers as Record<string, string>, SECRET, NOW)).toEqual({ ok: false, reason });
  });

  test("a stale timestamp re-signed by someone without the secret still fails on the signature", () => {
    const old = headersFor(BODY, NOW - 10 * 60_000);
    const forged = { ...old, [TIMESTAMP_HEADER]: new Date(NOW).toISOString() };
    expect(verifyHmac(BODY, forged, SECRET, NOW)).toEqual({ ok: false, reason: "bad_signature" });
  });
});

describe("token mode", () => {
  test("right token passes, wrong or missing fails", () => {
    expect(verifyToken({ [TOKEN_HEADER]: SECRET }, SECRET)).toEqual({ ok: true });
    expect(verifyToken({ [TOKEN_HEADER]: SECRET + "x" }, SECRET)).toEqual({ ok: false, reason: "bad_token" });
    expect(verifyToken({}, SECRET)).toEqual({ ok: false, reason: "bad_token" });
  });

  test("verifyRequest picks the mode; an HMAC signature is not a token", () => {
    expect(verifyRequest("token", BODY, { [TOKEN_HEADER]: SECRET }, SECRET, NOW).ok).toBe(true);
    expect(verifyRequest("token", BODY, headersFor(BODY, NOW), SECRET, NOW).ok).toBe(false);
    expect(verifyRequest("hmac", BODY, { [TOKEN_HEADER]: SECRET }, SECRET, NOW).ok).toBe(false);
  });
});

test("an empty secret never means accept everything", () => {
  const signedWithEmpty = headersFor(BODY, NOW, "");
  expect(verifyRequest("hmac", BODY, signedWithEmpty, "", NOW).ok).toBe(false);
  expect(verifyRequest("token", BODY, { [TOKEN_HEADER]: "" }, "", NOW).ok).toBe(false);
});

test("safeEqual compares strings of different lengths without throwing", () => {
  expect(safeEqual("abc", "abc")).toBe(true);
  expect(safeEqual("abc", "abcd")).toBe(false);
  expect(safeEqual("", "x")).toBe(false);
});
