// Run apps-script/Code.gs in Node against an in-memory sheet.
//
// It fakes only what Code.gs calls: SpreadsheetApp (one sheet, values only),
// LockService, PropertiesService and ContentService. Same idea as
// bilingual-sla-tracker's tests/fake-google.js, much smaller.
// Used by the demo's mock Sheets web app AND by the tests, so the demo runs
// the real Code.gs, not a copy of its logic. It doesn't prove Google behaves
// like the fake: the README's real-sheet check still matters.
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

export const CODE_GS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "apps-script", "Code.gs");

export type FakeOptions = { secret?: string | null; lockFree?: boolean };

export function fakeAppsScript(options: FakeOptions = {}) {
  let values: unknown[][] = [];
  let sheetExists = false;
  const lock = { held: false, released: 0 };
  const secret = options.secret === undefined ? "test-secret" : options.secret;

  const get = (r: number, c: number) => (values[r] && values[r][c] != null ? values[r][c] : "");
  const sheet = {
    // Like Google: an empty sheet gives [[""]].
    getDataRange: () => ({
      getValues: () => {
        const rows = Math.max(values.length, 1);
        const cols = Math.max(1, ...values.map((r) => r.length));
        return Array.from({ length: rows }, (_, i) => Array.from({ length: cols }, (_, j) => get(i, j)));
      },
    }),
    getRange: (row: number, col: number, numRows: number, numCols: number) => ({
      setValues: (vals: unknown[][]) => {
        if (vals.length !== numRows || vals.some((r) => r.length !== numCols)) {
          throw new Error(`setValues: expected ${numRows}x${numCols}`);
        }
        vals.forEach((r, i) => r.forEach((v, j) => {
          while (values.length < row + i) values.push([]);
          const target = values[row - 1 + i];
          while (target.length < col + j) target.push("");
          target[col - 1 + j] = v;
        }));
      },
    }),
  };

  const context = vm.createContext({
    SpreadsheetApp: {
      getActive: () => ({
        getSheetByName: (name: string) => (name === "Tickets" && sheetExists ? sheet : null),
        insertSheet: () => { sheetExists = true; return sheet; },
      }),
    },
    LockService: {
      getScriptLock: () => ({
        tryLock: () => { if (options.lockFree === false) return false; lock.held = true; return true; },
        releaseLock: () => { lock.held = false; lock.released++; },
      }),
    },
    PropertiesService: {
      getScriptProperties: () => ({ getProperty: (key: string) => (key === "SHARED_SECRET" ? secret : null) }),
    },
    ContentService: {
      MimeType: { JSON: "application/json" },
      createTextOutput: (text: string) => ({ text, setMimeType() { return this; } }),
    },
  });
  vm.runInContext(fs.readFileSync(CODE_GS, { encoding: "utf-8" }), context, { filename: "Code.gs" });

  return {
    // Call doPost the way Apps Script does and return the parsed JSON answer.
    post(body: string): { ok: boolean; action?: string; error?: string; row?: number } {
      const out = context.doPost({ postData: { contents: body } });
      return JSON.parse(out.text);
    },
    upsertRow: context.upsertRow as (values: unknown[][], row: object, headers: object) => {
      action: string; header: string[]; headerChanged: boolean; rowNumber: number; values: string[];
    },
    headerNames: context.HEADER_NAMES as Record<string, string[]>,
    columnKeys: context.COLUMN_KEYS as string[],
    values: () => values.map((r) => r.slice()),
    lock,
  };
}

export type FakeAppsScript = ReturnType<typeof fakeAppsScript>;
