# stripe-support-lab (DEMO)

Demo project: a Stripe **test-mode** billing support lab. Synthetic data only. No real customers, no real health data, no real secrets.

Shows what a product support engineer does with subscription billing: receive webhooks safely, store them idempotently, reproduce failed payments, reconcile data with SQL, and document the runbook.

## Status
- [x] Project 1: webhook receiver (signature check, idempotent storage, out-of-order guard, retry-safe) , in progress: needs live Stripe CLI run
- [ ] Project 2: failed-payment recovery workflow
- [ ] Project 3: SQL investigation pack (`sql/`)
- [ ] Project 4: alerting + analytics
- [ ] Project 5: runbook, tickets, privacy note (`docs/`)

## Architecture
```
Stripe (test) --events--> stripe listen --forward--> receiver (Node/Express)
                                                       | verify signature (400 if bad)
                                                       v
                                         PostgreSQL: stripe_events (UNIQUE event_id)
                                                       | handler per event type
                                                       v
                                  subscriptions / invoices / disputes (newer-event-wins)
```

## Run it
1. Stripe dashboard, **test mode**: create a product with a monthly price. Copy your `sk_test_...` key into `.env` (never paste it in chat or commit it).
2. `cp .env.example .env`, then fill `STRIPE_SECRET_KEY`.
3. `docker compose up -d` (Postgres on port 5433, schema auto-loaded).
4. `stripe login`, then `stripe listen --forward-to localhost:4242/webhook`. Copy the printed `whsec_...` into `.env` as `STRIPE_WEBHOOK_SECRET`.
5. `cd receiver && npm install && npm start`
6. In another terminal: `stripe trigger invoice.payment_failed` (also `invoice.paid`, `customer.subscription.updated`, `customer.subscription.deleted`, `charge.dispute.created`).
7. Check: `psql postgres://lab:lab@localhost:5433/stripe_lab -c "select event_id,type,status from stripe_events order by id desc limit 10;"`

## Tests
`cd receiver && npm test` runs without Postgres or Stripe. Covers: bad signature (400), malformed payload (400), duplicate delivery, out-of-order events, receiver failure then retry, email masking.

Manual cases still to document: receiver down then Stripe retries (stop the receiver, trigger, restart, `stripe events resend <evt_id>`).

## Design notes
- Idempotency: `UNIQUE INDEX ux_stripe_events_event_id`; insert uses `ON CONFLICT DO NOTHING`. A duplicate of a *processed* event returns 200 and does nothing; a duplicate of a *failed* event is reprocessed.
- Out-of-order: state rows only update when the incoming event's `created` is newer than `last_event_created`.
- Failure: processing errors return 500 so Stripe retries.
- Refuses to start unless the key is `sk_test_`.
