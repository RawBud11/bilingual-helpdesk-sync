// POST JSON with retries, shared by the Slack and Sheets senders.
//
// - 429 (rate limited): wait the seconds in Retry-After, then try again.
// - 5xx or a network error/timeout: wait 0.5 s, 1 s, 2 s (exponential backoff).
// - Other 4xx (bad URL, bad payload): retrying won't help, stop now.
// - At most 3 retries (4 tries in total), then the caller writes failed.jsonl.
// fetch and sleep are passed in, so tests can fake them and run instantly.

export type FetchFn = (url: string, init: RequestInit) => Promise<Response>;
export type SleepFn = (ms: number) => Promise<void>;

export type Wait = { status: number; ms: number };
export type SendResult = {
  ok: boolean;
  attempts: number;
  status: number;   // last HTTP status, 0 for a network error
  waits: Wait[];    // each pause before a retry, for the log line
  error: string;    // short reason when ok is false
  body: string;     // last response text
};

// What a 200 response body means. Apps Script always answers 200, so the
// Sheets sender reads {"ok": false, "error": "busy"} from the body.
export type BodyCheck = (text: string) => "ok" | "retry" | { error: string };

export type RetryOptions = {
  fetchFn?: FetchFn;
  sleep?: SleepFn;
  maxRetries?: number;
  baseDelayMs?: number;
  timeoutMs?: number;
  checkBody?: BodyCheck;
};

export const realSleep: SleepFn = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const MAX_RETRY_AFTER_S = 60;

function retryAfterMs(value: string | null): number {
  const seconds = Number(value);
  if (!Number.isFinite(seconds) || seconds < 0) return 1000;
  return Math.min(seconds, MAX_RETRY_AFTER_S) * 1000;
}

export async function postWithRetry(url: string, payload: unknown, options: RetryOptions = {}): Promise<SendResult> {
  const fetchFn = options.fetchFn || fetch;
  const sleep = options.sleep || realSleep;
  const maxRetries = options.maxRetries ?? 3;
  const baseDelayMs = options.baseDelayMs ?? 500;
  const timeoutMs = options.timeoutMs ?? 10_000;
  const checkBody = options.checkBody || (() => "ok" as const);
  const waits: Wait[] = [];
  let status = 0;
  let error = "";
  let body = "";

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    let waitMs = baseDelayMs * 2 ** attempt;
    try {
      // redirect "follow": Apps Script answers a POST with 302, and fetch
      // follows it with a GET that returns the JSON result.
      const res = await fetchFn(url, {
        method: "POST",
        headers: { "content-type": "application/json; charset=utf-8" },
        body: JSON.stringify(payload),
        redirect: "follow",
        signal: AbortSignal.timeout(timeoutMs),
      });
      status = res.status;
      body = await res.text();
      if (res.ok) {
        const verdict = checkBody(body);
        if (verdict === "ok") return { ok: true, attempts: attempt + 1, status, waits, error: "", body };
        if (verdict !== "retry") return { ok: false, attempts: attempt + 1, status, waits, error: verdict.error, body };
        error = "busy";
      } else if (status === 429) {
        error = "429 rate limited";
        waitMs = retryAfterMs(res.headers.get("retry-after"));
      } else if (status >= 500) {
        error = `HTTP ${status}`;
      } else {
        return { ok: false, attempts: attempt + 1, status, waits, error: `HTTP ${status}`, body };
      }
    } catch (err) {
      status = 0;
      error = err instanceof Error && err.name === "TimeoutError" ? "timeout" : "network error";
    }
    if (attempt < maxRetries) {
      waits.push({ status, ms: waitMs });
      await sleep(waitMs);
    }
  }
  return { ok: false, attempts: maxRetries + 1, status, waits, error, body };
}
