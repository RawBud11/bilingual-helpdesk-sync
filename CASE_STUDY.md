# Case study: urgent helpdesk tickets in Slack, every ticket in a Google Sheet

> **Demo scenario. Puentara is a fictional company.** It is a made-up money app for freelancers and small businesses in the US and Latin America. Every ticket, customer ID and number below is synthetic sample data.

## 1. The situation

Puentara's support team is small. Tickets arrive in the helpdesk, in English and Spanish. The agents talk to each other in Slack all day. The support manager tracks every ticket in a Google Sheet, because that's where the weekly numbers and the follow-ups live.

Nothing connects these three places. Someone copies tickets from the helpdesk into the Sheet and pastes the important ones into Slack, by hand, when they have a minute.

## 2. The problem and what it costs

Copying by hand works on a quiet day. On a busy day, it slips.

- **Urgent tickets wait.** A customer writes "Me robaron la tarjeta, bloquéenla ya" or "Someone changed my email". The ticket sits in the helpdesk until an agent happens to open it. Every minute matters when a card or an account is in someone else's hands.
- **The Sheet is wrong.** Rows are missing, duplicated or mistyped. The manager can't trust the numbers and spends time fixing them instead of helping the team.
- **Spanish tickets wait longer.** Nobody notices a Spanish ticket until a bilingual agent looks at the queue, so those customers get slower answers for no good reason.
- **Sensitive data leaks into chat.** Customers type card numbers and codes into ticket subjects. Pasting the subject into Slack spreads that data further.

The cost is time, stress for the team and frustrated customers who already had a bad day.

## 3. The solution, as the team sees it

Nobody copies tickets anymore.

When a customer writes in, the helpdesk sends the ticket to a small service. A few seconds later:

- **If it's urgent, it's in Slack.** "URGENT | PT-1102 | Card lost or stolen". The message says why it's urgent, which language the customer writes in ("Customer writes in Spanish: assign a Spanish-speaking agent."), the subject with the card number hidden, a link to the ticket and a short reminder: "A human handles this now. Contact the customer only through the secure channel."
- **If it's high priority, like a dispute, it's in Slack too**, with the right reminder: "Collect the facts and explain the timeline. Don't promise an outcome." A dispute the helpdesk marked "low" is raised to high.
- **Every ticket is in the Sheet**, one row per ticket, updated in place when the ticket changes. Language, category, priority and "Needs a human" are filled in. The team can choose English or Spanish headers and labels.
- **Nothing is posted twice.** If the helpdesk sends the same event again, it's ignored. A ticket that turns urgent later posts once more, then stops.
- **Fake requests are refused.** A request that isn't signed with the helpdesk's secret, or was changed on the way, or is too old, is rejected.

Agents still read the full ticket in the helpdesk. The body never goes to Slack or the Sheet.

## 4. What was built

- A small TypeScript webhook service that runs on Node, with no runtime dependencies.
- Signature checking in the Zendesk style, plus a token mode for helpdesks that don't sign their webhooks (Freshdesk).
- Slack alerts through an incoming webhook, with polite retries when Slack is busy.
- A Google Apps Script web app that adds or updates the Sheet row by ticket ID.
- English and Spanish everywhere: language detection, Slack text, Sheet headers and labels.
- A full offline demo with a mock helpdesk, mock Slack and mock Sheets, and 259 automated tests.

## 5. What the demo shows (sample data)

All numbers are from the scripted demo and the labeled test set. **Sample data, synthetic.**

In one run of `npm run demo`, the mock helpdesk sent 14 deliveries:

- 9 accepted, 3 refused (one unsigned, one too old, one tampered), 2 duplicate redeliveries ignored.
- 5 Slack posts: 3 urgent tickets (a stolen card in Spanish, a possible account takeover, and a "fees" ticket whose update mentioned a stolen card) and 2 high-priority ones (a dispute and a failed transfer).
- 7 Sheet rows, 2 of them updated in place.
- One Slack "too many requests" answer: the service waited 1 second and the retry worked. 0 failed deliveries.

On 80 labeled synthetic events, with the helpdesk category left blank so only the keyword rules could decide, the service marked **36 of 37 urgent events as urgent**, raised **0 of 43 non-urgent events** by mistake, and agreed with the expected category on **75 of 80**. The test set is small and made from the project's own templates, so this shows the rules work as designed, not how they would do on a real team's tickets. The one miss ("my number was moved to another SIM") is listed in the README with the other limits.

## 6. How this would work for a real team

- **Connect your helpdesk.** Zendesk webhooks are signed, and the service checks that signature. For Freshdesk, it uses a secret header over HTTPS. I'd map your ticket fields, including any custom category field, and test with a few real tickets on a test account first. The project has not been tested against live Zendesk, Freshdesk, Slack or Google yet.
- **Your categories and urgent rules.** I'd adjust the categories, the minimum priority for each one, and the urgent keyword rules to match how your customers actually write, in English and Spanish.
- **Your team's tone.** The Slack reminders and Sheet labels would be rewritten in your team's own words and language.
- **Your Slack channel and Sheet.** You choose which priorities post to Slack and which language the Sheet uses.
- **Where it runs.** It's a small service your team runs and exposes through a secure tunnel or proxy you already use.

Send me a few sample tickets and your Sheet's columns, and I'll show you how they would land in Slack and the Sheet.
