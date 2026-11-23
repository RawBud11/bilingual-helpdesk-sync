// HTTP edges: health check, wrong path or method, oversized and non-JSON bodies.
import http from "node:http";
import { afterAll, beforeAll, expect, test } from "vitest";
import { MAX_BODY_BYTES } from "../src/config.ts";
import { signedHeaders } from "../mock/helpdesk.ts";
import { SECRET, startRig, type Rig } from "./helpers.ts";

let rig: Rig;
beforeAll(async () => { rig = await startRig(); });
afterAll(async () => { await rig.close(); });

const base = () => rig.url.replace("/webhooks/helpdesk", "");

test("GET /health -> 200", async () => {
  const res = await fetch(base() + "/health");
  expect([res.status, await res.json()]).toEqual([200, { ok: true }]);
});

test("unknown path -> 404, GET on the webhook -> 405", async () => {
  expect((await fetch(base() + "/nope", { method: "POST" })).status).toBe(404);
  expect((await fetch(rig.url)).status).toBe(405);
});

test("a body over 256 KB -> 413, also when sent without Content-Length (chunked)", async () => {
  const big = "x".repeat(MAX_BODY_BYTES + 1);
  expect((await fetch(rig.url, { method: "POST", body: big })).status).toBe(413);

  const status = await new Promise<number>((resolve, reject) => {
    const req = http.request(rig.url, { method: "POST", headers: { "transfer-encoding": "chunked" } }, (res) => {
      res.resume();
      resolve(res.statusCode || 0);
    });
    req.on("error", reject);
    for (let i = 0; i < 5; i++) req.write("y".repeat(64 * 1024));
    req.end();
  });
  expect(status).toBe(413);
  expect(rig.logs.filter((l) => l.includes("body too large -> 413")).length).toBe(2);
});

test("signed but not JSON -> 400", async () => {
  const body = "not json";
  const res = await fetch(rig.url, { method: "POST", body, headers: signedHeaders(body, SECRET, Date.now()) });
  expect([res.status, (await res.json()).error]).toEqual([400, "body is not valid JSON"]);
});

test("a bad request is never parsed before the signature check (401 comes first)", async () => {
  const res = await fetch(rig.url, { method: "POST", body: "not json" });
  expect(res.status).toBe(401);
});
