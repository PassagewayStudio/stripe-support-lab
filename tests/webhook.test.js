// Runs without Postgres or Stripe: in-memory store + real Stripe signature code.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const Stripe = createRequire(new URL('../receiver/', import.meta.url))('stripe');
import { createApp } from '../receiver/src/app.js';
import { maskEmail } from '../receiver/src/mask.js';

const SECRET = 'whsec_test_secret';
const stripe = new Stripe('sk_test_dummy');
const verify = (raw, sig) => stripe.webhooks.constructEvent(raw, sig, SECRET);

function memoryStore() {
  const events = new Map(), subs = new Map();
  return {
    events, subs, failNext: false,
    async insertEvent(e) { if (events.has(e.id)) return false; events.set(e.id, { status: 'received' }); return true; },
    async getEventStatus(id) { return events.get(id)?.status; },
    async markProcessed(id) { events.get(id).status = 'processed'; },
    async markFailed(id) { events.get(id).status = 'failed'; },
    async upsertSubscription({ id, status, at }) {
      if (this.failNext) { this.failNext = false; throw new Error('db down'); }
      const cur = subs.get(id);
      if (!cur || cur.at < at) subs.set(id, { status, at });
    },
    async upsertInvoice() {}, async insertDispute() {},
  };
}

const evt = (id, created, status, type = 'customer.subscription.updated') => ({
  id, type, created, object: 'event',
  data: { object: { id: 'sub_1', customer: 'cus_1', status } },
});

async function post(app, body, { sign = true, sig } = {}) {
  const payload = typeof body === 'string' ? body : JSON.stringify(body);
  const header = sig ?? (sign ? stripe.webhooks.generateTestHeaderString({ payload, secret: SECRET }) : 'bad');
  const server = app.listen(0);
  try {
    const r = await fetch(`http://127.0.0.1:${server.address().port}/webhook`, {
      method: 'POST', headers: { 'stripe-signature': header, 'content-type': 'application/json' }, body: payload,
    });
    return { status: r.status, json: await r.json() };
  } finally { server.close(); }
}

test('bad signature -> 400 and nothing stored', async () => {
  const store = memoryStore();
  const r = await post(createApp({ store, verify }), evt('evt_1', 100, 'active'), { sign: false });
  assert.equal(r.status, 400);
  assert.equal(store.events.size, 0);
});

test('malformed payload with valid signature -> 400', async () => {
  const store = memoryStore();
  const r = await post(createApp({ store, verify }), '{not json');
  assert.equal(r.status, 400);
  assert.equal(store.events.size, 0);
});

test('duplicate delivery is processed once', async () => {
  const store = memoryStore(); const app = createApp({ store, verify });
  const e = evt('evt_dup', 100, 'active');
  assert.deepEqual((await post(app, e)).json, { received: true });
  assert.deepEqual((await post(app, e)).json, { duplicate: true });
  assert.equal(store.events.size, 1);
});

test('out-of-order: older event does not overwrite newer state', async () => {
  const store = memoryStore(); const app = createApp({ store, verify });
  await post(app, evt('evt_new', 200, 'canceled'));
  await post(app, evt('evt_old', 100, 'active')); // arrives late
  assert.equal(store.subs.get('sub_1').status, 'canceled');
});

test('receiver failure -> 500, retry of same event then succeeds', async () => {
  const store = memoryStore(); const app = createApp({ store, verify });
  const e = evt('evt_retry', 100, 'active');
  store.failNext = true;
  assert.equal((await post(app, e)).status, 500);
  assert.equal(store.events.get('evt_retry').status, 'failed');
  assert.equal((await post(app, e)).status, 200); // Stripe retry
  assert.equal(store.subs.get('sub_1').status, 'active');
});

test('emails are masked for logs', () => {
  assert.equal(maskEmail('jane.doe@example.com'), 'j***@example.com');
});
