import { describe, expect, it, vi } from 'vitest';
import { Keypair } from '@stellar/stellar-sdk';
import { DemoStore } from './demo-store';
import { reconcilePendingHorizonPayments } from './payment-reconciliation-worker';
import type { Payment } from '../types';
import type { StellarPaymentOutcome } from './stellar';

const hash = 'a'.repeat(64);

describe('background Horizon payment reconciliation', () => {
  it.each(['Verified', 'Failed'] as const)('persists Horizon %s outcomes for unresolved payments', async (status) => {
    const store = new DemoStore();
    const consumer = (await store.findUserById('demo-consumer'))!;
    const payment = await store.createStellarPayment({
      consumer, requestId: 'demo-request-active', source: Keypair.random().publicKey(), amountAsset: '1',
    });
    await store.updatePayment(payment.id, {
      status: 'Submitted', stellarTxHash: hash, expectedStatus: 'Pending', expectedTxHash: null,
    });
    const outcome: StellarPaymentOutcome = {
      status, txHash: hash, ledger: 6407749, message: `Horizon confirms ${status}.`,
    };
    const inspect = vi.fn(async (_payment: Payment) => outcome);

    await reconcilePendingHorizonPayments(store, inspect);

    const saved = (await store.listPayments(consumer)).find((item) => item.id === payment.id);
    expect(saved).toMatchObject({ status, stellarTxHash: hash, ledger: 6407749 });
    expect(inspect).toHaveBeenCalledWith(expect.objectContaining({ id: payment.id, stellarTxHash: hash }));
  });

  it('leaves a missing Horizon record unresolved instead of falsely declaring failure', async () => {
    const store = new DemoStore();
    const consumer = (await store.findUserById('demo-consumer'))!;
    const payment = await store.createStellarPayment({
      consumer, requestId: 'demo-request-active', source: Keypair.random().publicKey(), amountAsset: '1',
    });
    await store.updatePayment(payment.id, {
      status: 'Submitted', stellarTxHash: hash, expectedStatus: 'Pending', expectedTxHash: null,
    });
    const inspect = vi.fn(async (): Promise<StellarPaymentOutcome> => ({
      status: 'Verification pending', txHash: hash, message: 'Horizon has not indexed this transaction yet.',
    }));

    await reconcilePendingHorizonPayments(store, inspect);

    const saved = (await store.listPayments(consumer)).find((item) => item.id === payment.id);
    expect(saved?.status).toBe('Verification pending');
    expect(saved?.stellarTxHash).toBe(hash);
  });
});
