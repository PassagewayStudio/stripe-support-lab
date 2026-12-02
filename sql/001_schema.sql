-- Demo schema, synthetic/test-mode data only.
CREATE TABLE IF NOT EXISTS stripe_events (
  id            BIGSERIAL PRIMARY KEY,
  event_id      TEXT NOT NULL,
  type          TEXT NOT NULL,
  stripe_created TIMESTAMPTZ NOT NULL,
  received_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  status        TEXT NOT NULL DEFAULT 'received',  -- received | processed | failed
  processed_at  TIMESTAMPTZ,
  error         TEXT,
  payload       JSONB NOT NULL
);
-- Idempotency: the same Stripe event can never be stored (or processed) twice.
CREATE UNIQUE INDEX IF NOT EXISTS ux_stripe_events_event_id ON stripe_events (event_id);

CREATE TABLE IF NOT EXISTS subscriptions (
  stripe_subscription_id TEXT PRIMARY KEY,
  stripe_customer_id     TEXT NOT NULL,
  status                 TEXT NOT NULL,
  last_event_created     TIMESTAMPTZ NOT NULL,  -- out-of-order guard
  updated_at             TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS invoices (
  stripe_invoice_id      TEXT PRIMARY KEY,
  stripe_customer_id     TEXT,
  stripe_subscription_id TEXT,
  status                 TEXT NOT NULL,         -- paid | payment_failed
  amount_due             BIGINT,
  last_event_created     TIMESTAMPTZ NOT NULL,
  updated_at             TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS disputes (
  stripe_dispute_id  TEXT PRIMARY KEY,
  stripe_charge_id   TEXT,
  reason             TEXT,
  status             TEXT,
  amount             BIGINT,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);
