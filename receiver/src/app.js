import express from 'express';
import { handlers } from './handlers.js';
import { log } from './mask.js';

// `verify(rawBody, signatureHeader)` returns the parsed event or throws.
export function createApp({ store, verify }) {
  const app = express();

  app.get('/health', (_req, res) => res.json({ ok: true }));

  // Raw body is REQUIRED: the signature is computed over the exact bytes Stripe sent.
  app.post('/webhook', express.raw({ type: '*/*' }), async (req, res) => {
    let event;
    try {
      event = verify(req.body, req.headers['stripe-signature']);
    } catch (err) {
      log('signature_rejected', { reason: err.message });
      return res.status(400).json({ error: 'invalid signature or payload' });
    }
    log('event_received', { event_id: event.id, type: event.type });

    try {
      const isNew = await store.insertEvent(event);
      if (!isNew) {
        const status = await store.getEventStatus(event.id);
        if (status === 'processed') {
          log('duplicate_skipped', { event_id: event.id });
          return res.status(200).json({ duplicate: true });
        }
        log('reprocessing_unfinished', { event_id: event.id, status }); // earlier attempt failed
      }

      const handler = handlers[event.type];
      if (handler) await handler(store, event);
      else log('unhandled_type', { event_id: event.id, type: event.type });

      await store.markProcessed(event.id);
      log('event_processed', { event_id: event.id });
      return res.status(200).json({ received: true });
    } catch (err) {
      await store.markFailed(event.id, err.message).catch(() => {});
      log('event_failed', { event_id: event.id, error: err.message });
      return res.status(500).json({ error: 'processing failed' }); // Stripe will retry
    }
  });

  return app;
}
