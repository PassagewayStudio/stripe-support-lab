// One handler per event type. Each is idempotent and out-of-order safe:
// a row is only overwritten by an event that is NEWER than the one that last wrote it.
const ts = (event) => new Date(event.created * 1000);

export const handlers = {
  async 'invoice.payment_failed'(store, event) {
    const inv = event.data.object;
    await store.upsertInvoice({
      id: inv.id, customer: inv.customer, subscription: inv.subscription,
      status: 'payment_failed', amount_due: inv.amount_due, at: ts(event),
    });
  },
  async 'invoice.paid'(store, event) {
    const inv = event.data.object;
    await store.upsertInvoice({
      id: inv.id, customer: inv.customer, subscription: inv.subscription,
      status: 'paid', amount_due: inv.amount_due, at: ts(event),
    });
  },
  async 'customer.subscription.updated'(store, event) {
    const s = event.data.object;
    await store.upsertSubscription({ id: s.id, customer: s.customer, status: s.status, at: ts(event) });
  },
  async 'customer.subscription.deleted'(store, event) {
    const s = event.data.object;
    await store.upsertSubscription({ id: s.id, customer: s.customer, status: 'canceled', at: ts(event) });
  },
  async 'charge.dispute.created'(store, event) {
    const d = event.data.object;
    await store.insertDispute({ id: d.id, charge: d.charge, reason: d.reason, status: d.status, amount: d.amount });
  },
};
