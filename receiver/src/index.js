import Stripe from 'stripe';
import { createApp } from './app.js';
import { createPgStore } from './store-pg.js';
import { log } from './mask.js';

const { STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET, DATABASE_URL, PORT = 4242 } = process.env;
if (!STRIPE_SECRET_KEY?.startsWith('sk_test_')) throw new Error('Refusing to start: STRIPE_SECRET_KEY must be a sk_test_ key (test mode only).');
if (!STRIPE_WEBHOOK_SECRET || !DATABASE_URL) throw new Error('Missing STRIPE_WEBHOOK_SECRET or DATABASE_URL (see .env.example).');

const stripe = new Stripe(STRIPE_SECRET_KEY);
const verify = (raw, sig) => stripe.webhooks.constructEvent(raw, sig, STRIPE_WEBHOOK_SECRET);

createApp({ store: createPgStore(DATABASE_URL), verify }).listen(PORT, () => log('listening', { port: Number(PORT) }));
