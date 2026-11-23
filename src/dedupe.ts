// Remember what we already handled, in a small JSON file that survives a
// restart. Helpdesks retry a webhook when they don't get a quick answer (and
// sometimes when they do), so the same event can arrive several times.
//
// Two things are remembered:
// 1. events: one key per event, ticket ID + event type + updated_at
//    ("PT-1003|created|2026-11-23T14:05:00Z"). A key seen before = duplicate.
//    Only the last 5,000 keys are kept; older events won't be redelivered.
// 2. slack: the highest priority already posted to Slack per ticket. A ticket
//    raised to urgent on a later update posts once more, then never again.
import fs from "node:fs";
import path from "node:path";
import { DEDUPE_MAX_KEYS, PRIORITIES, type Priority } from "./config.ts";

type StateFile = { events: string[]; slack: Record<string, Priority> };

export function eventKey(ticketId: string, event: string, updatedAt: string): string {
  return [ticketId, event, updatedAt].join("|");
}

export class StateStore {
  file: string;
  events: Set<string>;
  slack: Map<string, Priority>;

  constructor(file: string) {
    this.file = file;
    const state = readState(file);
    this.events = new Set(state.events);
    this.slack = new Map(Object.entries(state.slack));
  }

  hasEvent(key: string): boolean {
    return this.events.has(key);
  }

  addEvent(key: string): void {
    this.events.add(key);
    // A Set keeps insertion order, so the first keys are the oldest.
    for (const old of this.events) {
      if (this.events.size <= DEDUPE_MAX_KEYS) break;
      this.events.delete(old);
    }
    try {
      this.save();
    } catch (err) {
      // Not saved = not seen: forget it, so the helpdesk's retry gets in.
      this.events.delete(key);
      throw err;
    }
  }

  slackPosted(ticketId: string): Priority | undefined {
    return this.slack.get(ticketId);
  }

  markSlackPosted(ticketId: string, priority: Priority): void {
    this.slack.delete(ticketId); // re-insert so this ticket counts as recent
    this.slack.set(ticketId, priority);
    for (const old of this.slack.keys()) {
      if (this.slack.size <= DEDUPE_MAX_KEYS) break;
      this.slack.delete(old);
    }
    this.save();
  }

  // Write to a temporary file, then rename: a crash mid-write leaves the old
  // file intact instead of half a JSON file.
  save(): void {
    const data: StateFile = { events: [...this.events], slack: Object.fromEntries(this.slack) };
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = this.file + ".tmp";
    fs.writeFileSync(tmp, JSON.stringify(data), { encoding: "utf-8" });
    replaceFile(tmp, this.file);
  }
}

// On Windows, antivirus or the search indexer can hold the file for a moment
// and rename fails with EPERM/EBUSY (seen in testing: hundreds of fast saves).
// Wait a little and try again, up to about half a second in total.
function replaceFile(from: string, to: string): void {
  for (let attempt = 1; ; attempt++) {
    try {
      fs.renameSync(from, to);
      return;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code || "";
      if (!["EPERM", "EACCES", "EBUSY"].includes(code) || attempt >= 10) throw err;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10 * attempt); // short synchronous pause
    }
  }
}

function readState(file: string): StateFile {
  let text: string;
  try {
    text = fs.readFileSync(file, { encoding: "utf-8" });
  } catch {
    return { events: [], slack: {} }; // first run: no file yet
  }
  try {
    const data = JSON.parse(text);
    const events = Array.isArray(data.events) ? data.events.filter((k: unknown) => typeof k === "string") : [];
    const slack: Record<string, Priority> = {};
    for (const [id, p] of Object.entries(data.slack || {})) {
      if ((PRIORITIES as readonly unknown[]).includes(p)) slack[id] = p as Priority;
    }
    return { events, slack };
  } catch {
    // Keep the broken file for a person to look at, and start fresh.
    const aside = file + ".broken-" + Date.now();
    fs.renameSync(file, aside);
    console.warn(`State file was not valid JSON. Moved it to ${aside} and started with an empty state.`);
    return { events: [], slack: {} };
  }
}
