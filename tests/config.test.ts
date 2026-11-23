// Demo mode when no Slack or Sheets URL is set; real mode only with all four
// values; never an "accept unsigned webhooks" mode.
import { spawnSync } from "node:child_process";
import path from "node:path";
import { expect, test } from "vitest";
import { ConfigError, DEMO_WEBHOOK_SECRET, loadConfig } from "../src/config.ts";

const REAL = {
  WEBHOOK_SECRET: "a-long-webhook-secret-value",
  SLACK_WEBHOOK_URL: "https://hooks.slack.example/services/x",
  SHEETS_WEBAPP_URL: "https://script.google.example/macros/s/x/exec",
  SHEETS_SHARED_SECRET: "sheets-secret",
};

test("no environment at all -> demo mode with the demo secret", () => {
  const c = loadConfig({});
  expect(c).toMatchObject({ mode: "demo", webhookSecret: DEMO_WEBHOOK_SECRET, lang: "en", slackMinPriority: "high", port: 8787, host: "127.0.0.1" });
});

test("all four values -> real mode", () => {
  expect(loadConfig({ ...REAL, OUTPUT_LANGUAGE: "es" })).toMatchObject({ mode: "real", lang: "es", webhookSecret: REAL.WEBHOOK_SECRET });
});

test("missing WEBHOOK_SECRET in real mode stops with a clear message", () => {
  expect(() => loadConfig({ ...REAL, WEBHOOK_SECRET: "" })).toThrow(ConfigError);
  expect(() => loadConfig({ ...REAL, WEBHOOK_SECRET: "" })).toThrow(/Real mode needs WEBHOOK_SECRET in \.env/);
});

test("one URL without the other is an error, not half a demo", () => {
  expect(() => loadConfig({ SLACK_WEBHOOK_URL: REAL.SLACK_WEBHOOK_URL })).toThrow(/WEBHOOK_SECRET, SHEETS_WEBAPP_URL, SHEETS_SHARED_SECRET/);
});

test.each([
  [{ ...REAL, WEBHOOK_SECRET: "short" }, /too short/],
  [{ ...REAL, SLACK_WEBHOOK_URL: "http://hooks.slack.example/x" }, /must start with https/],
  [{ SLACK_MIN_PRIORITY: "medium" }, /SLACK_MIN_PRIORITY must be one of/],
  [{ WEBHOOK_AUTH: "none" }, /WEBHOOK_AUTH must be "hmac" or "token"/],
  [{ PORT: "abc" }, /PORT must be a number/],
])("bad value %#", (env, message) => {
  expect(() => loadConfig(env)).toThrow(message);
});

test("with OUTPUT_LANGUAGE=es the error is fully in Spanish", () => {
  expect(() => loadConfig({ OUTPUT_LANGUAGE: "es", SLACK_MIN_PRIORITY: "media" }))
    .toThrow('SLACK_MIN_PRIORITY debe ser uno de estos valores: low, normal, high, urgent (recibido: "media").');
  expect(() => loadConfig({ OUTPUT_LANGUAGE: "es", SLACK_WEBHOOK_URL: REAL.SLACK_WEBHOOK_URL }))
    .toThrow(/^El modo real necesita WEBHOOK_SECRET, SHEETS_WEBAPP_URL, SHEETS_SHARED_SECRET en \.env\./);
});

test("npm run serve with a half-set environment exits 1 with the message, no stack trace", () => {
  const r = spawnSync(process.execPath, [path.resolve("src/server.ts")], {
    env: { PATH: process.env.PATH, SYSTEMROOT: process.env.SYSTEMROOT, SLACK_WEBHOOK_URL: REAL.SLACK_WEBHOOK_URL },
    encoding: "utf-8", timeout: 20_000, cwd: path.resolve("tests"), // no .env in tests/
  });
  expect(r.status).toBe(1);
  expect(r.stderr).toContain("Configuration problem: Real mode needs WEBHOOK_SECRET");
  expect(r.stderr).not.toMatch(/at .*\.ts:\d+/);
});
