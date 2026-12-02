import pg from 'pg';

export function createPgStore(connectionString) {
  const pool = new pg.Pool({ connectionString });
  return {
    pool,
    // Returns true if newly inserted, false if event_id already existed.
    async insertEvent(event) {
      const r = await pool.query(
        `INSERT INTO stripe_events (event_id, type, stripe_created, payload)
         VALUES ($1,$2,to_timestamp($3),$4)
         ON CONFLICT (event_id) DO NOTHING RETURNING id`,
        [event.id, event.type, event.created, event]
      );
      return r.rowCount === 1;
    },
    async getEventStatus(eventId) {
      const r = await pool.query('SELECT status FROM stripe_events WHERE event_id=$1', [eventId]);
      return r.rows[0]?.status;
    },
    async markProcessed(eventId) {
      await pool.query("UPDATE stripe_events SET status='processed', processed_at=now(), error=NULL WHERE event_id=$1", [eventId]);
    },
    async markFailed(eventId, error) {
      await pool.query("UPDATE stripe_events SET status='failed', error=$2 WHERE event_id=$1", [eventId, String(error).slice(0, 500)]);
    },
    // WHERE clause = out-of-order guard: stale events do not overwrite newer state.
    async upsertSubscription({ id, customer, status, at }) {
      await pool.query(
        `INSERT INTO subscriptions (stripe_subscription_id, stripe_customer_id, status, last_event_created)
         VALUES ($1,$2,$3,$4)
         ON CONFLICT (stripe_subscription_id) DO UPDATE
           SET status=EXCLUDED.status, last_event_created=EXCLUDED.last_event_created, updated_at=now()
           WHERE subscriptions.last_event_created < EXCLUDED.last_event_created`,
        [id, customer, status, at]
      );
    },
    async upsertInvoice({ id, customer, subscription, status, amount_due, at }) {
      await pool.query(
        `INSERT INTO invoices (stripe_invoice_id, stripe_customer_id, stripe_subscription_id, status, amount_due, last_event_created)
         VALUES ($1,$2,$3,$4,$5,$6)
         ON CONFLICT (stripe_invoice_id) DO UPDATE
           SET status=EXCLUDED.status, amount_due=EXCLUDED.amount_due, last_event_created=EXCLUDED.last_event_created, updated_at=now()
           WHERE invoices.last_event_created < EXCLUDED.last_event_created`,
        [id, customer, subscription, status, amount_due, at]
      );
    },
    async insertDispute({ id, charge, reason, status, amount }) {
      await pool.query(
        `INSERT INTO disputes (stripe_dispute_id, stripe_charge_id, reason, status, amount)
         VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING`,
        [id, charge, reason, status, amount]
      );
    },
  };
}
