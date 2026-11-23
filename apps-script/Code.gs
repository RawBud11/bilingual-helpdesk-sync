// Puentara helpdesk sync: the Google Sheet side. Puentara is a fictional company.
//
// A small web app that receives one ticket row at a time from the Node sync
// server and inserts it, or updates the row with the same Ticket ID.
//
// Setup (details in the README):
// 1. Open the Google Sheet > Extensions > Apps Script. Paste this file.
// 2. Project Settings > Script properties: add SHARED_SECRET (a long random
//    value). Put the same value in SHEETS_SHARED_SECRET in the server's .env.
// 3. Deploy > New deployment > Web app. Execute as: Me. Who has access:
//    Anyone. Copy the URL that ends in /exec into SHEETS_WEBAPP_URL.
//
// Why the secret is in the JSON body: doPost(e) can't read request headers.
// Why "Anyone": the server has no Google login. The secret is what keeps
// strangers out, so keep it long and private.
// Why LockService: two requests at the same moment could both decide "this
// ticket is new" and add two rows. The lock makes them take turns.
// Apps Script always answers HTTP 200, so errors are sent as {"ok": false}.

var SHEET_NAME = "Tickets";

var COLUMN_KEYS = [
  "ticket_id", "updated_at", "created_at", "status", "customer_id", "channel", "language",
  "category", "priority", "needs_human", "subject", "link", "last_event", "synced_at",
];

// Each column is found by its English or Spanish header (same text as
// src/strings.ts; a test checks they match) or one of the extra names, so a
// sheet with either set of headers, or your own, works. Matching ignores
// case and accents. Add your own header names here if they differ.
var HEADER_NAMES = {
  ticket_id: ["Ticket ID", "ID del ticket", "id", "ticket", "ticket number", "numero de ticket"],
  updated_at: ["Updated", "Actualizado", "updated at", "last updated", "ultima actualizacion"],
  created_at: ["Created", "Creado", "created at", "fecha de creacion", "creado el"],
  status: ["Status", "Estado"],
  customer_id: ["Customer ID", "ID del cliente", "customer", "cliente"],
  channel: ["Channel", "Canal"],
  language: ["Language", "Idioma"],
  category: ["Category", "Categoría"],
  priority: ["Priority", "Prioridad"],
  needs_human: ["Needs a human", "Requiere atención humana", "needs human", "requiere una persona"],
  subject: ["Subject (masked)", "Asunto (enmascarado)", "subject", "asunto"],
  link: ["Link", "Enlace", "url"],
  last_event: ["Last event", "Último evento"],
  synced_at: ["Synced at", "Sincronizado el"],
};

function doPost(e) {
  var request;
  try {
    request = JSON.parse(e.postData.contents);
  } catch (err) {
    return reply_({ ok: false, error: "bad_request" });
  }
  var secret = PropertiesService.getScriptProperties().getProperty("SHARED_SECRET");
  if (!secret) return reply_({ ok: false, error: "not_configured" });
  if (!request || typeof request.secret !== "string" || !sameText_(request.secret, secret)) {
    return reply_({ ok: false, error: "unauthorized" });
  }
  if (!request.row || !request.row.ticket_id) return reply_({ ok: false, error: "bad_request" });

  var lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return reply_({ ok: false, error: "busy" }); // the server retries
  try {
    var ss = SpreadsheetApp.getActive();
    var sheet = ss.getSheetByName(SHEET_NAME) || ss.insertSheet(SHEET_NAME);
    var result = upsertRow(sheet.getDataRange().getValues(), request.row, request.headers || {});
    if (result.headerChanged) sheet.getRange(1, 1, 1, result.header.length).setValues([result.header]);
    if (result.action !== "skipped_older") {
      sheet.getRange(result.rowNumber, 1, 1, result.values.length).setValues([result.values]);
    }
    return reply_({ ok: true, action: result.action, row: result.rowNumber });
  } finally {
    lock.releaseLock();
  }
}

// The upsert, as a plain function on a 2D array (tested locally with vitest).
// values: the whole sheet (row 1 = headers). row: {key: text}. headers:
// {key: header text} used when a column is missing and has to be added.
// Returns { action, header, headerChanged, rowNumber, values }.
function upsertRow(values, row, headers) {
  var header = (values[0] || []).map(function (h) { return String(h == null ? "" : h); });
  while (header.length && header[header.length - 1].trim() === "") header.pop();
  var hasHeader = header.length > 0;
  var headerChanged = false;
  var col = {};
  COLUMN_KEYS.forEach(function (key) {
    var i = findColumn_(header, key, headers[key]);
    if (i === -1) {
      header.push(headers[key] || HEADER_NAMES[key][0]);
      i = header.length - 1;
      headerChanged = true;
    }
    col[key] = i;
  });

  var id = String(row.ticket_id).trim();
  var rowNumber = -1;
  for (var r = 1; r < values.length; r++) {
    if (String(values[r][col.ticket_id] == null ? "" : values[r][col.ticket_id]).trim() === id) {
      rowNumber = r + 1;
      break;
    }
  }
  var existing = rowNumber > 0 ? values[rowNumber - 1] : [];

  // Webhooks can arrive out of order (a retry of an old event after a newer
  // one). Never overwrite a row with older ticket data.
  if (rowNumber > 0 && isOlder_(row.updated_at, existing[col.updated_at])) {
    return { action: "skipped_older", header: header, headerChanged: headerChanged, rowNumber: rowNumber, values: [] };
  }

  var out = [];
  for (var c = 0; c < header.length; c++) out.push(existing[c] == null ? "" : existing[c]);
  COLUMN_KEYS.forEach(function (key) {
    if (key in row) out[col[key]] = cellText_(row[key]);
  });
  var action = rowNumber > 0 ? "updated" : "inserted";
  if (rowNumber < 0) rowNumber = hasHeader ? values.length + 1 : 2;
  return { action: action, header: header, headerChanged: headerChanged, rowNumber: rowNumber, values: out };
}

function findColumn_(header, key, sentHeader) {
  var names = HEADER_NAMES[key].concat(sentHeader ? [sentHeader] : []).map(fold_);
  for (var i = 0; i < header.length; i++) {
    if (names.indexOf(fold_(header[i])) !== -1) return i;
  }
  return -1;
}

// Lowercase, no accents, single spaces: "Categoría" and "categoria" match.
function fold_(text) {
  return String(text == null ? "" : text).normalize("NFD").replace(/[̀-ͯ]/g, "")
    .toLowerCase().replace(/\s+/g, " ").trim();
}

// A subject that starts with = + - or @ would run as a formula in Sheets
// (a customer could type "=HYPERLINK(...)"). A leading ' makes it plain text.
function cellText_(value) {
  var text = String(value == null ? "" : value);
  return /^[=+\-@]/.test(text) ? "'" + text : text;
}

// Sheets may turn an ISO date into a Date object, so accept both.
function toTime_(value) {
  if (value instanceof Date) return value.getTime();
  var time = Date.parse(String(value == null ? "" : value));
  return isNaN(time) ? null : time;
}

function isOlder_(incoming, current) {
  var a = toTime_(incoming);
  var b = toTime_(current);
  return a !== null && b !== null && a < b;
}

// Compare every character, so the time taken doesn't show how much matched.
function sameText_(a, b) {
  var diff = a.length ^ b.length;
  for (var i = 0; i < Math.max(a.length, b.length); i++) {
    diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }
  return diff === 0;
}

function reply_(body) {
  return ContentService.createTextOutput(JSON.stringify(body)).setMimeType(ContentService.MimeType.JSON);
}
