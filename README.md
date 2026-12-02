# stripe-support-lab

> **Demo project.** Stripe **test mode** only. Synthetic data only: no real customers, no real health data, no real secrets.

A hands-on billing support lab. It shows what a product support engineer does with subscription billing: receive webhooks safely, store them idempotently, trace payments through a database, and (in later projects) recover failed payments, reconcile data with SQL, alert on problems, and document runbooks.

## Status

| Project | Description | State |
|---|---|---|
| 1 | Webhook receiver: signature check, idempotent storage in PostgreSQL | Done (see [Test results](#test-results)) |
| 2 | Failed-payment recovery workflow | Not started |
| 3 | SQL investigation pack (`sql/`) | Not started |
| 4 | Alerting and analytics | Not started |
| 5 | Runbook, sample tickets, privacy note (`docs/`) | Stubs only |

## How it works

```
Stripe (test) --events--> stripe listen --forward--> receiver (Node/Express)
                                                       |  verify signature (400 if bad)
                                                       v
                                      PostgreSQL: stripe_events (UNIQUE event_id)
                                                       |  one handler per event type
                                                       v
                              subscriptions / invoices / disputes (newer event wins)
```

Design choices:
- **Signature verification.** The receiver reads the raw request body and checks Stripe's signature. Bad signature or malformed payload returns 400 and nothing is stored.
- **Idempotency.** `stripe_events` has a unique index on `event_id` and inserts use `ON CONFLICT DO NOTHING`. A repeat of a processed event returns 200 and does nothing. A repeat of a *failed* event is reprocessed.
- **Out-of-order safety.** State rows only update when the incoming event is newer than the one that last wrote them (`last_event_created`).
- **Retries.** If processing fails, the receiver returns 500 so Stripe retries.
- **Test mode only.** The receiver refuses to start unless the key begins with `sk_test_`.
- **Masking.** Emails and card-like numbers are masked in logs (`receiver/src/mask.js`).

Handled events: `invoice.payment_failed`, `invoice.paid`, `customer.subscription.updated`, `customer.subscription.deleted`, `charge.dispute.created`.

## Prerequisites

- Node.js 22+
- Docker Desktop
- A Stripe account in test mode (sandbox) with one product and a monthly price
- [Stripe CLI](https://docs.stripe.com/stripe-cli), logged in to the sandbox

## Setup

1. **Configure environment.** `cp .env.example .env`, then set `STRIPE_SECRET_KEY` to your `sk_test_...` key. `.env` is gitignored. Never commit it.
2. **Start Postgres.** `docker compose up -d` (port 5433; the schema in `sql/001_schema.sql` loads automatically).
3. **Install the receiver.** `cd receiver && npm install`

## Run it

Use three terminal windows. All three must stay open.

| Window | Command | You should see |
|---|---|---|
| A: forwarder | `stripe listen --forward-to localhost:4242/webhook --events invoice.payment_failed,invoice.paid,customer.subscription.updated,customer.subscription.deleted,charge.dispute.created` | `Ready!` and a `whsec_...` signing secret |
| B: receiver | `cd receiver && npm start` | a `listening` log line |
| C: triggers | `stripe trigger invoice.payment_failed` (and the other event types) | `Trigger succeeded` |

First run: copy the `whsec_...` value from window A into `.env` as `STRIPE_WEBHOOK_SECRET`, then restart the receiver (it reads `.env` only at startup).

Check the results:

```bash
docker compose exec db psql -U lab -d stripe_lab -c "select event_id,type,status,received_at from stripe_events order by id desc limit 10;"
```

## Tests

```bash
cd receiver && npm test
```

Runs without Postgres or Stripe (in-memory store, real Stripe signature code). Covers bad signature, malformed payload, duplicate delivery, out-of-order events, failure then retry, and email masking.

## Test results

Each case from the Project 1 plan, with how it was verified.

| Case | Expected | Verified by |
|---|---|---|
| Bad signature | 400, nothing stored | Automated test |
| Malformed payload | 400, nothing stored | Automated test |
| Duplicate delivery | Processed once | Automated test and live (`stripe events resend`) |
| Out-of-order events | Older event does not overwrite newer state | Automated test |
| Receiver failure, then retry | 500, then success on retry | Automated test |
| Receiver down, then retried | Event stored once after recovery | Live run (below) |
| All five event types | Stored as `processed`; database matches dashboard | Live run (below) |

**All five event types.** Triggered each event type against the sandbox. Seven events were stored, all `processed`, and the invoice, subscription and dispute rows matched the Stripe dashboard.

**Duplicate delivery (live).** Resent an already-processed event with `stripe events resend <evt_id>`. The receiver logged `duplicate_skipped` and the row count did not change.

**Receiver down, then retried (live).** Stopped the receiver and triggered `invoice.paid`; nothing was stored while it was down. A few minutes after the receiver restarted, the event was delivered and stored. A manual `stripe events resend` of the same event was then logged as `duplicate_skipped`, with exactly one row for it. The cause of the delay was not confirmed (the failed first attempt was not captured), but the result is clear: an outage plus redelivery plus manual resend did not double-process.

## Known issues and gotchas

- **`stripe listen` needs `--events`.** Newer CLI versions refuse to start without `--events`, `--all-snapshot` or `--all-thin`.
- **`stripe trigger charge.dispute.created` fails.** The CLI's built-in fixture sends a parameter Stripe no longer accepts (`payment_method_types`). Workaround: create a payment with the dispute test method, which opens a test dispute automatically:
  ```bash
  stripe payment_intents create --amount=2000 --currency=usd \
    --payment-method=pm_card_createDispute --confirm \
    -d "automatic_payment_methods[enabled]=true" \
    -d "automatic_payment_methods[allow_redirects]=never"
  ```
- **Nothing arrives if `stripe listen` is not running.** Stripe records the event, but nothing forwards it to the receiver.
- **Port 4242 in use.** Only one receiver can run at a time. A second `npm start` fails with `EADDRINUSE`.
- **Receiver not running means `connection refused`** in the listen window. Events are not stored until it is back up.

## Repository layout

```
receiver/        Express app: signature check, handlers, Postgres store, masking
sql/             Schema (001_schema.sql); investigation queries come in Project 3
tests/           Automated tests for the receiver
workflows/       n8n / automation workflows (Project 2)
docs/            runbook.md and privacy-note.md (stubs for Project 5)
.github/         CI: tests plus gitleaks secret scan
```

## Security and privacy

- Stripe test mode only; no real payment data or customer data.
- No secrets in the repo: `.env` is gitignored, `.env.example` holds placeholders, and CI runs a gitleaks scan.
- Emails and card-like numbers are masked in logs.
