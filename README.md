# Bilingual Helpdesk Sync (EN/ES): helpdesk to Slack and Google Sheets

Sends urgent and high-priority helpdesk tickets to a Slack channel and logs every ticket in a Google Sheet, in English or Spanish, so a small support team sees a stolen card or a hacked account in minutes instead of whenever someone checks the helpdesk.

> **Demo scenario.** Puentara is a fictional money app for freelancers and small businesses in the US and Latin America. All tickets, customers and IDs are synthetic. This tool uses no AI: every rule is plain TypeScript you can read.

![Rendering of real output captured from npm run demo](docs/screenshot.png)

*`docs/screenshot.png` is an HTML rendering of real output captured from `npm run demo` (the text in `docs/demo_output.txt`), not a photo of a terminal. Its footer says so. `&lt;!channel&gt;` is the escaped subject, so Slack won't ping the whole channel.*

## The problem

A small support team gets tickets in Zendesk or Freshdesk, talks in Slack, and the manager tracks everything in a Google Sheet. Someone copies tickets across by hand. Urgent ones, like a stolen card or "someone changed my email", sit unseen until a person opens the helpdesk. The Sheet falls behind, with duplicate and mistyped rows. Spanish tickets wait longer because nobody notices them until a bilingual agent looks.

## What it does

- **Verifies Zendesk webhook signatures.** HMAC-SHA256 over the timestamp plus the raw body, compared in constant time. Unsigned, tampered or wrong-secret requests get a 401. So do requests signed more than 5 minutes ago or more than 1 minute in the future (Zendesk doesn't set a freshness window; these limits are this project's choice, to stop old requests from being replayed). Bodies over 256 KB get a 413.
- **Token mode for helpdesks that don't sign** (Freshdesk automation webhooks): a shared secret in an `X-Webhook-Token` header, over HTTPS only. Token mode has no replay protection (see [Limitations](#limitations)).
- **Reads different helpdesk formats.** An alias table maps `id` / `ticket_id`, `description` / `body`, a `{"ticket": {...}}` wrapper and similar names to one ticket shape. Missing ticket ID, event or update time gets a 400.
- **Detects the customer's language** from subject and body: English, Spanish, mixed, or not detected.
- **Sets category and priority.** It keeps the helpdesk category when it is one of the 9 shared categories; otherwise a keyword safety net picks one. Priority is the highest of the helpdesk priority and the category minimum: a dispute marked "low" becomes high.
- **Always marks three cases urgent**, whatever the helpdesk says: a lost or stolen card, a charge the customer doesn't recognize (fraud), and a possible account takeover.
- **Posts to Slack** (incoming webhook): urgent tickets always, others at or above `SLACK_MIN_PRIORITY` (default `high`). The message has the ticket ID, category, priority, the customer's language ("Customer writes in Spanish: assign a Spanish-speaking agent."), the masked subject cut to 120 characters, a link to the ticket and a fixed team reminder. A ticket posts again only when its priority goes up, so a ticket raised to urgent on a later update posts once more, then never again.
- **Logs every ticket in a Google Sheet** through a small Apps Script web app (`apps-script/Code.gs`) that inserts or updates the row by ticket ID. Headers and labels in English or Spanish.
- **Ignores redeliveries.** Each event gets a key (ticket ID + event + update time) saved in `data/state/seen.json`, which survives a restart. The same event sent three times gives one Slack post and one Sheet row.
- **Retries politely.** It answers the helpdesk with 202 right away and processes events one at a time in the background. On a Slack 429 it waits the `Retry-After` seconds. On a 5xx, a timeout or a network error it waits 0.5 s, 1 s, 2 s (3 retries at most). Anything still failing goes to `output/failed.jsonl`, with IDs and reasons only.
- **Keeps customer text out of Slack, the Sheet and the logs.** Card numbers, CVVs, codes and labeled passwords in the subject are masked. The ticket body is used only to classify, in memory, and is never sent or logged. Log lines carry the ticket ID, event and decision.
- **English or Spanish output** (`OUTPUT_LANGUAGE=en|es`): Slack text, Sheet headers and values, console lines and error messages.
- **Runs offline in demo mode**, with a mock helpdesk, mock Slack and mock Sheets on 127.0.0.1. No accounts, no keys.
- Zero runtime dependencies: Node's built-in `http`, `crypto`, `fs` and `fetch`. 259 automated tests.

## Quick start

You need **Node.js 22.18 or newer** (TypeScript runs directly in Node, no build step) and Git. No API key, no Slack, no Google account.

On Windows, clone into a short path such as `C:\dev\` to stay clear of long-path problems.

**PowerShell (Windows PowerShell 5.1 or PowerShell 7):**

```powershell
New-Item -ItemType Directory -Force C:\dev | Out-Null
cd C:\dev
git clone https://github.com/RawBud11/bilingual-helpdesk-sync.git bilingual-helpdesk-sync
cd bilingual-helpdesk-sync
npm ci
npm test
npm run demo
npm run demo -- --lang es
npm run eval
```

**bash (macOS, Linux, Git Bash):**

```bash
mkdir -p ~/dev && cd ~/dev
git clone https://github.com/RawBud11/bilingual-helpdesk-sync.git bilingual-helpdesk-sync
cd bilingual-helpdesk-sync
npm ci
npm test
npm run demo
npm run demo -- --lang es
npm run eval
```

On the Windows 11 build machine (Node v26.13.0, npm 11.20.0, npm cache already filled, 2026-11-23), `npm ci` took about 6 seconds and `npm test` about 9 seconds (259 tests). A first install on a new machine downloads a few dozen small dev packages and can take longer.

`npm run typecheck` runs the TypeScript compiler with no output files.

### Accents in Windows PowerShell 5.1

The console shows accents correctly. Windows PowerShell 5.1 garbles them when you **pipe or redirect** output (for example into `Select-Object` or `Out-File`). Run this first in the same window:

```powershell
[Console]::OutputEncoding = [Text.Encoding]::UTF8
npm run demo -- --lang es | Select-Object -First 20
Get-Content output\sheet.csv -Encoding UTF8
```

In bash: `head -20 output/sheet.csv`.

### Run the server yourself (still demo mode)

`npm run demo` plays a fixed script and stops. To run the server and send it events from a second window:

```powershell
# window 1
npm run serve
# window 2
Invoke-RestMethod http://127.0.0.1:8787/health
npm run send -- --url http://127.0.0.1:8787/webhooks/helpdesk data/events.json
```

```bash
# window 1
npm run serve
# window 2
curl http://127.0.0.1:8787/health
npm run send -- --url http://127.0.0.1:8787/webhooks/helpdesk data/events.json
```

With no `.env`, the server starts in demo mode with mock Slack and Sheets. `npm run send` signs the 40 sample events in `data/events.json` the way Zendesk does. Send them a second time and every line says `duplicate (ignored)`, because the server remembers them in `data/state/seen.json`. To start fresh, stop the server and delete that folder (`Remove-Item -Recurse -Force data\state` in PowerShell, `rm -rf data/state` in bash). Stop the server with Ctrl+C.

## Example output

Real output captured on Windows 11, Node v26.13.0, 2026-11-23. All tickets and counts are **sample data, synthetic**. Ports are random and change on every run. The full capture is in `docs/demo_output.txt`.

### `npm run demo`

```text
Puentara (fictional) helpdesk sync: scripted demo, all on 127.0.0.1
DEMO MODE: Slack and Sheets are local mocks
Webhook receiver: http://127.0.0.1:54382/webhooks/helpdesk (health: /health)
Mock Slack:        http://127.0.0.1:54380/services/demo
Mock Sheets:       http://127.0.0.1:54381/macros/s/demo/exec
Mock helpdesk:     sends 14 scripted deliveries

  PT-1101  created  accepted  Normal  Fees  English  -> Sheet  (no Slack: below High)
  PT-1102  created  accepted  Urgent  Card lost or stolen  Spanish  -> Slack, Sheet
  PT-1103  created  accepted  High  Charge dispute  English  -> Slack, Sheet
  PT-1103  created  duplicate (ignored)
  PT-1103  created  duplicate (ignored)
  rejected  unsigned request -> 401
  PT-1105  created  accepted  High  Failed or pending transfer  Mixed  -> Slack, Sheet
  rejected  stale timestamp -> 401
  > Mock Slack will answer 429 to the next post
  PT-1106  created  accepted  Urgent  Account access  English  -> Slack, Sheet  (Slack 429 -> waited 1s, retry ok)
  rejected  bad signature (tampered body or wrong secret) -> 401
  PT-1107  created  accepted  Normal  Tax forms  Spanish  -> Sheet  (no Slack: below High)
  PT-1101  updated  accepted  Urgent  Fees  English  -> Slack, Sheet
  PT-1101  updated  accepted  Urgent  Fees  English  -> Sheet  (Slack already posted)
  PT-1108  created  accepted  Low  App bug  Spanish  -> Sheet  (no Slack: below High)

Summary from this run
  Deliveries received: 14
  Accepted:            9
  Rejected (401):      3
  Duplicates ignored:  2
  Slack posts:         5
  Sheet rows:          7 (7 inserted, 2 updates)
  Failed deliveries:   0
```

Two Slack messages from the same run, as the mock Slack received them:

```text
  | *High | PT-1103 | Charge dispute*
  | Priority raised from Low (helpdesk) to High.
  | Customer writes in English.
  | Subject: Charged twice for one invoice
  | Open the ticket: https://puentara-demo.example/tickets/PT-1103
  | Reminder: Collect the facts and explain the timeline. Don't promise an outcome.

  | *URGENT | PT-1101 | Fees*
  | Priority raised from Normal (helpdesk) to Urgent.
  | Why urgent: the ticket mentions a lost or stolen card.
  | Customer writes in English.
  | Subject: Question about fees
  | Open the ticket: https://puentara-demo.example/tickets/PT-1101
  | Reminder: A human handles this now. Contact the customer only through the secure channel.
  | Reminder: Link the published fee page. Fee refunds are a team lead's decision.
  | Reminder: Block the card first, then help with a replacement.
```

PT-1101 was filed as "Fees". Its update says the card was stolen, so it became urgent and posted once. The helpdesk category is kept, and the "Why urgent" line and the extra reminder show the team why.

### `npm run demo -- --lang es` (Spanish)

```text
Sincronización de helpdesk de Puentara (ficticia): demo guionada, todo en 127.0.0.1
MODO DEMO: Slack y Sheets son simulaciones locales

  PT-1102  creado  aceptado  Urgente  Tarjeta perdida o robada  Español  -> Slack, Hoja
  PT-1103  creado  duplicado (ignorado)
  rechazado  solicitud sin firma -> 401
  PT-1106  creado  aceptado  Urgente  Acceso a la cuenta  Inglés  -> Slack, Hoja  (Slack 429 -> esperó 1 s, el reintento funcionó)
  PT-1108  creado  aceptado  Baja  Error en la app  Español  -> Hoja  (sin Slack: por debajo de Alta)

  | *URGENTE | PT-1102 | Tarjeta perdida o robada*
  | Se subió la prioridad de Baja (helpdesk) a Urgente.
  | Por qué es urgente: el ticket menciona una tarjeta perdida o robada.
  | El cliente escribe en español: asigna un agente que hable español.
  | Asunto: Me robaron la tarjeta [CARD NUMBER MASKED], bloquéenla ya
  | Abre el ticket: https://puentara-demo.example/tickets/PT-1102
  | Recuerda: Lo atiende una persona ahora. Contacta al cliente solo por el canal seguro.
  | Recuerda: Primero bloquea la tarjeta y luego ayuda con la reposición.
```

(Selected lines from one run; the full output is in `docs/demo_output.txt`.) The card number the customer typed in the subject is masked before it reaches Slack. Mask labels stay in English in both languages.

### The Sheet (`output/sheet.csv`, Spanish run, two of seven rows)

```text
ID del ticket,Actualizado,Creado,Estado,ID del cliente,Canal,Idioma,Categoría,Prioridad,Requiere atención humana,Asunto (enmascarado),Enlace,Último evento,Sincronizado el
PT-1102,2026-11-23T13:02:00Z,2026-11-23T13:02:00Z,new,CUS-0102,chat,Español,Tarjeta perdida o robada,Urgente,Sí,"Me robaron la tarjeta [CARD NUMBER MASKED], bloquéenla ya",https://puentara-demo.example/tickets/PT-1102,creado,2026-11-23T22:34:06.166Z
PT-1108,2026-11-23T13:12:00Z,2026-11-23T13:12:00Z,new,CUS-0108,email,Español,Error en la app,Baja,No,La app se cierra sola,https://puentara-demo.example/tickets/PT-1108,creado,2026-11-23T22:34:07.285Z
```

Status and channel stay as the helpdesk sends them ("new", "email"), even in the Spanish Sheet.

### `npm run eval` (urgent routing on labeled sample data)

```text
Urgent routing on 80 labeled events (sample data, synthetic)
Helpdesk category left blank and helpdesk priority low or normal, so only the keyword rules can make a ticket urgent.

  Urgent recall:      36/37 urgent events marked urgent and posted to Slack (97.3%)
  False alarms:       0/43 non-urgent events marked urgent
  Category agreement: 75/80 (93.8%)

Missed urgent:
  PT-2075 "Lost my number"
```

In short: **36/37 urgent, 0/43 false alarms, 75/80 category agreement, on synthetic labeled events.** During review, new labeled events were added *before* new keyword patterns were written, so the patterns weren't fitted to the test. Still, the set is small and synthetic, made from this project's own templates. It is not a measure of real-world accuracy. `npm run eval -- --lang es` prints the same report in Spanish.

## How it works

The helpdesk sends a webhook to `POST /webhooks/helpdesk`. The server checks the signature (or token), reads the JSON into one ticket shape, and checks whether it has seen this event before. A new event is saved as seen, answered with 202, and put in a queue. One at a time, each event is classified (language, category, priority, urgent rules), posted to Slack if it is urgent or high enough, and sent to the Apps Script web app, which inserts or updates the row. Failures after retries go to `output/failed.jsonl`.

```text
helpdesk --POST--> verify --> read fields --> seen before? --yes--> 200 "duplicate"
                                                   | no
                                           save key, answer 202
                                                   |
                                   queue (one at a time, in memory)
                                                   |
                           classify --> Slack (urgent or >= min) --> Sheet (every event)
                                                   |
                                   still failing after retries --> output/failed.jsonl
```

| File | What it does |
|---|---|
| `src/server.ts` | HTTP server, `/webhooks/helpdesk` and `/health`, demo or real mode |
| `src/verify.ts` | Zendesk-style HMAC check and token check, timestamp window |
| `src/normalize.ts` | Field alias table, required fields |
| `src/classify.ts` | Category, priority floors, urgent keyword rules (EN/ES) |
| `src/pipeline.ts` | The path of one event: verify, dedupe, 202, queue, Slack, Sheet |
| `src/dedupe.ts` | Idempotency keys and "already posted" priorities in a JSON file |
| `src/http.ts` | POST with retries: 429 `Retry-After`, 5xx backoff |
| `src/slack.ts`, `src/sheets.ts` | Build and send the Slack message and the Sheet row |
| `src/mask.ts`, `src/language.ts` | Masking and language detection |
| `src/strings.ts` | Every EN/ES text the tool shows |
| `apps-script/Code.gs` | The Google Sheet side: secret check, lock, upsert by ticket ID |
| `mock/` | Mock helpdesk (signs like Zendesk), mock Slack, mock Sheets |
| `scripts/` | Demo, eval and the seeded sample-data generator |

## Connect it for real

> **Not tested against real services.** This project has **not** been tested against real Zendesk, Freshdesk, Slack or Google accounts. The signing scheme and the Apps Script protocol are covered by tests with mocks, and the Zendesk scheme was checked against Zendesk's documentation on 2026-11-23. Menu names and placeholder names below may differ from what you see. Check your vendor's current docs and try it on a test account first.

Real mode starts only when all four of `WEBHOOK_SECRET`, `SLACK_WEBHOOK_URL`, `SHEETS_WEBAPP_URL` and `SHEETS_SHARED_SECRET` are set. If one is missing, the server stops with a message naming it. There is no "accept unsigned webhooks" setting.

### 1. Create `.env`

```powershell
Copy-Item .env.example .env
```

```bash
cp .env.example .env
```

**Replace every placeholder value.** The placeholders look valid enough to pass the startup checks, so an unedited copy starts real mode and every post fails. Never commit `.env` (it is in `.gitignore`).

### 2. Slack incoming webhook

1. Create a Slack app for your workspace (api.slack.com/apps), open **Incoming Webhooks** and turn them on.
2. **Add New Webhook to Workspace**, pick the channel, and copy the URL that starts with `https://hooks.slack.com/`.
3. Put it in `SLACK_WEBHOOK_URL`. Set `SLACK_MIN_PRIORITY` (`low`, `normal`, `high` or `urgent`). Urgent tickets post either way.

### 3. Google Sheet (Apps Script web app)

1. Open the Google Sheet, then **Extensions > Apps Script**. Paste all of `apps-script/Code.gs`.
2. **Project Settings > Script properties**: add `SHARED_SECRET` with a long random value. Put the same value in `SHEETS_SHARED_SECRET`.
3. **Deploy > New deployment > Web app**. Execute as: **Me**. Who has access: **Anyone**. Authorize it.
4. Copy the URL that ends in `/exec` into `SHEETS_WEBAPP_URL`.

"Anyone" is needed because the server has no Google login. The shared secret is what keeps strangers out, so keep it long and private. Apps Script can't read request headers, so the secret travels in the JSON body. Rows go to a tab called `Tickets` (created if missing). Columns are found by their English or Spanish header, ignoring case and accents. After you edit `Code.gs`, update the existing deployment with a new version so the `/exec` URL stays the same.

### 4. Run the server and expose it

```text
npm run serve
```

It prints `REAL MODE: posting to your Slack webhook and Sheets web app` and listens on `127.0.0.1:8787`. The helpdesk needs a public **HTTPS** URL, so expose the server through a tunnel or reverse proxy your team already uses. This project doesn't set up hosting. The server's clock must be correct: signatures more than 5 minutes old or 1 minute ahead are refused.

To check the Slack and Sheet side before touching the helpdesk, send the 40 sample events with your real secret (from a second window):

```text
npm run send -- --url http://127.0.0.1:8787/webhooks/helpdesk data/events.json
```

This posts synthetic Puentara tickets to your real channel and Sheet, so use a test channel and a test Sheet.

### 5a. Zendesk (signed webhooks, `WEBHOOK_AUTH=hmac`)

Zendesk signs each request with `X-Zendesk-Webhook-Signature` (base64 HMAC-SHA256 of the timestamp plus the raw body) and `X-Zendesk-Webhook-Signature-Timestamp`.

1. **Admin Center > Apps and integrations > Webhooks**: create a webhook connected to triggers. Endpoint: `https://<your-public-host>/webhooks/helpdesk`, method POST, format JSON.
2. Open the webhook and reveal its **signing secret**. Put it in `WEBHOOK_SECRET` (16 characters or more). Keep `WEBHOOK_AUTH=hmac`.
3. Create two triggers that notify this webhook: one for "Ticket is created" with `"event":"created"`, one for "Ticket is updated" with `"event":"updated"`. JSON body:

```json
{"event":"updated","ticket_id":"{{ticket.id}}","subject":"{{ticket.title}}","description":"{{ticket.description}}","priority":"{{ticket.priority}}","status":"{{ticket.status}}","category":"<your category field>","customer_id":"{{ticket.requester.id}}","channel":"{{ticket.via}}","created_at":"{{ticket.created_at_with_timestamp}}","updated_at":"{{ticket.updated_at_with_timestamp}}"}
```

Check every placeholder in Zendesk's placeholder reference before you rely on it. Three things matter:

- `ticket_id`, `event` and `updated_at` are required. `updated_at` must change on every update, because it is part of the duplicate key; two updates with the same value count as one.
- `category` is optional. If you use a custom dropdown, make its values the category IDs (`card_lost_stolen`, `charge_dispute`, ...) or the English or Spanish labels. Anything else is ignored and the keyword safety net decides.
- Send the requester's ID, not their name or email. The tool never needs contact details.

Set `HELPDESK_TICKET_URL_TEMPLATE=https://<your-subdomain>.zendesk.com/agent/tickets/{id}` for the Slack and Sheet links.

### 5b. Freshdesk (token mode, `WEBHOOK_AUTH=token`)

Freshdesk automation webhooks don't sign requests. They offer an API key option and custom headers, and that's it. So use token mode:

1. Set `WEBHOOK_AUTH=token` and a long random `WEBHOOK_SECRET`.
2. **Admin > Workflows > Automations**: in a "Ticket creation" rule and a "Ticket updates" rule, add the action **Trigger webhook**. Method POST, encoding JSON, URL `https://<your-public-host>/webhooks/helpdesk`.
3. Add a custom header `X-Webhook-Token` with the same value as `WEBHOOK_SECRET`.
4. Build the JSON body with Freshdesk's placeholders, using the same field names as the Zendesk example (`"event":"created"` in the creation rule, `"event":"updated"` in the updates rule). Freshdesk's numeric priorities (1 to 4) are understood. Make sure you have a placeholder for the update time, since `updated_at` is required.

**Token mode has no replay protection.** Anyone who sees one request can send it again later, and the server accepts it if that exact event isn't in the duplicate list. Use HTTPS only, keep the token secret, and prefer a signing helpdesk when you can.

### What happens when something fails

- **Slack or Sheets is down or slow:** the server retries (see above), then writes the event to `output/failed.jsonl` with the ticket ID and reason. To resend it, update the ticket in the helpdesk, which creates a new event.
- **The server can't save its state file:** it answers 500 and forgets the event, so a retry gets in. Helpdesks typically retry failed deliveries, but how often and for how long depends on the helpdesk. Check your helpdesk's retry policy.
- **The server crashes:** events already answered with 202 but not yet processed are lost, because the queue lives in memory. The duplicate list on disk prevents double posts after a restart, but it can't bring back a lost event.

## When it doesn't work

- **`Port 8787 is already in use`:** close the other program or set `PORT` in `.env`.
- **Every webhook gets 401:** wrong `WEBHOOK_SECRET`, wrong `WEBHOOK_AUTH`, or the server clock is off by more than a minute. A signature timestamp without a time zone is read as the server's local time; Zendesk's should be in UTC.
- **400 `missing fields`:** the JSON body lacks `ticket_id`, `event` or `updated_at`, or uses a name not in the alias table (`src/normalize.ts`).
- **Sheets fails with "answer is not JSON":** the web app isn't deployed with access "Anyone", so Google returned a sign-in page.
- **Sheets fails with `unauthorized` or `not_configured`:** `SHEETS_SHARED_SECRET` doesn't match the `SHARED_SECRET` script property, or it isn't set.
- **A `duplicate (ignored)` line prints before the first copy's `accepted` line:** normal. The first copy is still being processed in the background.
- **Accents look wrong in a CSV in Excel:** the files are UTF-8; import them as UTF-8. Google Sheets reads them fine.

## Safety and support rules

- **Urgent cases always reach a person.** Lost or stolen cards, charges the customer doesn't recognize and possible account takeovers are urgent and posted to Slack even with `SLACK_MIN_PRIORITY=urgent` and a helpdesk priority of "low" (tested with about a dozen phrasings in each language).
- **Priority floors.** Anyone can raise a priority; nobody can set it below the category minimum. A stolen card is always urgent; disputes, account access, identity checks and failed transfers are at least high.
- **"Needs a human" column** is Yes for every urgent ticket and for money, fraud, disputes, account access, identity checks, fees and tax forms. Only app bugs and general questions get No.
- **Fixed team reminders:** disputes "Don't promise an outcome"; tax forms "No tax advice. Point to official resources."; urgent "A human handles this now. Contact the customer only through the secure channel."
- **It never writes to customers.** Every string is checked by a test: none asks for a card number, PIN, CVV, password or code, and none promises a refund.
- **Minimal data leaves the server.** Masked subject only, never the body, never contact details. Slack text is escaped so a subject can't ping `@channel`. Sheet cells starting with `=`, `+`, `-` or `@` get a leading `'` so they can't run as formulas.
- **Secrets stay in `.env`.** No compliance certification is claimed.

## Limitations

- **Urgent detection is a keyword safety net in English and Spanish.** Indirect wording can be missed, for example "my number was moved to another SIM", "el cajero no me devolvió la tarjeta", or a charge in another city while the customer is at home. Agents should still set the helpdesk category: a ticket filed as "Card lost or stolen" is always urgent through the category floor, even when the wording slips past every rule.
- **Some innocent tickets are escalated on purpose.** A bare "phishing", "scam" or "estafa" is urgent ("Is there phishing training for my team?"), and so is "I got a login alert when I logged in from my new laptop, that was me". Missing fraud costs more than one extra Slack alert.
- **Masking gaps.** The subject is sent as typed when a password has no colon or "is" ("password Hunter2!"), uses "pass:" as the label, has no label at all, or when a CVV is split by a space ("cvv: 12 3").
- **Attachments aren't read.** A screenshot of a strange charge counts for nothing; only subject and body text are checked.
- **Only English and Spanish** (and a mix of both). Other languages show "language not detected", and only the helpdesk priority and category apply.
- **In-memory queue.** An event accepted (202) but not yet processed is lost if the process crashes. The duplicate list survives a restart, and helpdesks typically retry failed deliveries, but there is no durable queue.
- **Token mode (Freshdesk) has no replay protection.**
- **Mask labels stay in English** (`[CARD NUMBER MASKED]`, `[CODE MASKED]`, `[PASSWORD MASKED]`) in both output languages. Status and channel values stay as the helpdesk sends them.
- **The duplicate list keeps the last 5,000 events**, and it depends on `updated_at` changing with every update.
- **One-way and push-only.** It doesn't read from the Zendesk or Freshdesk APIs and doesn't write back. Slack messages have no buttons or threads (incoming webhooks only).
- **No hosting.** You run it and expose it through your own tunnel or proxy.
- **Not tested against real Zendesk, Freshdesk, Slack or Google.**
- **The eval set is small and synthetic** (80 events), made from the project's own templates.

## Ideas for next steps

- `npm run replay` to resend entries from `output/failed.jsonl`.
- More urgent patterns for the misses listed above: SIM swaps, an ATM keeping the card, a charge in one place while the customer is in another.
- A durable queue (SQLite) for teams that need "no event lost on a crash".
- A Slack thread per ticket (needs a full Slack app instead of an incoming webhook).
- Answer 503 with `Retry-After` instead of 500 when the state file can't be saved.

## About the data

Puentara is a fictional company. All tickets, customer IDs and ticket links are synthetic, made by `scripts/seed.ts` from a fixed seed (`npm run seed` rebuilds them). Card numbers, CVVs and codes in the sample data are obviously fake. No real customer or bank data is used.

## How this was built

Built with AI-assisted development tools; I planned, reviewed and tested it.

## License

MIT. See [LICENSE](LICENSE).
