import type { Payment, Store, User } from '../types.js';
import { reconcileStellarPayment, type StellarPaymentOutcome } from './stellar.js';

const systemAdmin: User = {
  id: 'powercircle-horizon-reconciler', name: 'Horizon reconciler', email: 'system@powercircle.invalid',
  role: 'admin', createdAt: new Date(0).toISOString(),
};
const unresolvedStatuses = new Set(['Pending', 'Submitted', 'Verification pending']);

/** Reconcile stored Testnet hashes without relying on a consumer keeping the page open. */
export async function reconcilePendingHorizonPayments(
  store: Store,
  inspect: (payment: Payment) => Promise<StellarPaymentOutcome> = reconcileStellarPayment,
): Promise<void> {
  const payments = await store.listPayments(systemAdmin);
  const pending = payments.filter((payment) => !payment.demo && payment.network === 'testnet' && payment.asset === 'XLM'
    && Boolean(payment.stellarTxHash) && unresolvedStatuses.has(payment.status));
  for (const payment of pending) {
    const txHash = payment.stellarTxHash!;
    try {
      const outcome = await inspect(payment);
      if (outcome.txHash !== txHash) continue;
      if (outcome.status === 'Verification pending') {
        if (payment.status !== 'Verification pending') {
          await store.updatePayment(payment.id, {
            status: 'Verification pending', expectedStatus: payment.status, expectedTxHash: txHash,
          });
        }
        continue;
      }
      await store.updatePayment(payment.id, {
        status: outcome.status, stellarTxHash: txHash, ledger: outcome.ledger,
        expectedStatus: payment.status, expectedTxHash: txHash,
      });
    } catch {
      // Horizon errors and concurrent updates are retried on the next worker pass.
    }
  }
}

export function startHorizonPaymentReconciler(store: Store, intervalMs = 10_000): () => void {
  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    try { await reconcilePendingHorizonPayments(store); }
    catch (error) { console.error('Background Horizon reconciliation pass failed.', error); }
    finally { running = false; }
  };
  const timer = setInterval(() => { void run(); }, intervalMs);
  timer.unref?.();
  void run();
  return () => clearInterval(timer);
}
