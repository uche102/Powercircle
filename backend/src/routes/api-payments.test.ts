import express, { type NextFunction, type Request, type Response } from 'express';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  Account, Asset, Keypair, Memo, Networks, Operation, TransactionBuilder,
} from '@stellar/stellar-sdk';
import { DemoStore } from '../lib/demo-store';
import { DomainError } from '../lib/errors';
import {
  reconcileStellarPayment, stellarTransactionHash, submitAndVerifyStellarPayment,
} from '../lib/stellar';
import { signSession } from '../middleware/auth';
import type { Payment, User } from '../types';
import { createApiRouter } from './api';

// This test replaces only the network boundary. XDR decoding, hashing, routing,
// authorization and persistence remain the real implementations.
vi.mock('../lib/stellar', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/stellar')>();
  return {
    ...actual,
    submitAndVerifyStellarPayment: vi.fn(),
    reconcileStellarPayment: vi.fn(),
  };
});

const submitMock = vi.mocked(submitAndVerifyStellarPayment);
const reconcileMock = vi.mocked(reconcileStellarPayment);

interface Fixture {
  store: DemoStore;
  consumer: User;
  payment: Payment;
  source: Keypair;
  transactionXdr: string;
  txHash: string;
  baseUrl: string;
  token: string;
}

let server: Server | undefined;

async function fixture(): Promise<Fixture> {
  const store = new DemoStore();
  const consumer = (await store.findUserById('demo-consumer'))!;
  const profile = (await store.getProvider('demo-provider-greengrid'))!;
  const source = Keypair.random();
  await store.updateProvider('demo-user-greengrid', { ...profile, stellarPublicKey: Keypair.random().publicKey() });
  const payment = await store.createStellarPayment({ consumer, requestId: 'demo-request-active', source: source.publicKey(), amountAsset: '1' });
  const transaction = new TransactionBuilder(new Account(source.publicKey(), '1'), { fee: '100', networkPassphrase: Networks.TESTNET })
    .addOperation(Operation.payment({ destination: payment.stellarDestination!, asset: Asset.native(), amount: payment.amountAsset }))
    .addMemo(Memo.text(payment.stellarMemo!))
    .setTimeout(300)
    .build();
  transaction.sign(source);
  const txHash = stellarTransactionHash(transaction);
  await store.updatePayment(payment.id, { status: 'Pending', stellarPreparedHash: txHash, expectedStatus: 'Pending', expectedTxHash: null });

  const app = express();
  app.use(express.json());
  app.use('/api', createApiRouter(store));
  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (error instanceof DomainError) return res.status(error.statusCode).json({ error: error.message });
    return res.status(500).json({ error: 'Test server error.' });
  });
  server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server!.once('listening', resolve));
  const address = server.address() as AddressInfo;
  return { store, consumer, payment, source, transactionXdr: transaction.toXDR(), txHash, baseUrl: `http://127.0.0.1:${address.port}/api`, token: signSession(consumer) };
}

beforeEach(() => { vi.clearAllMocks(); });
afterEach(async () => {
  if (!server) return;
  await new Promise<void>((resolve, reject) => server!.close((error) => error ? reject(error) : resolve()));
  server = undefined;
});

describe('payment API submission boundary (mocked network)', () => {
  it('persists verified only after the backend result and rejects an altered replay', async () => {
    const f = await fixture();
    submitMock.mockResolvedValue({ status: 'Verified', txHash: f.txHash, ledger: 456, message: 'Mocked submission boundary.' });
    const response = await fetch(`${f.baseUrl}/payments/${f.payment.id}/stellar/submit`, {
      method: 'POST', headers: { authorization: `Bearer ${f.token}`, 'content-type': 'application/json' }, body: JSON.stringify({ signedXdr: f.transactionXdr }),
    });
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.payment.status).toBe('Verified');
    expect((await f.store.listPayments(f.consumer)).find((item) => item.id === f.payment.id)?.status).toBe('Verified');
    expect(submitMock).toHaveBeenCalledWith(expect.objectContaining({ status: 'Submitted' }), f.transactionXdr);

    const altered = fixtureTransactionWithFee(f.payment, f.source, '200');
    const replay = await fetch(`${f.baseUrl}/payments/${f.payment.id}/stellar/submit`, {
      method: 'POST', headers: { authorization: `Bearer ${f.token}`, 'content-type': 'application/json' }, body: JSON.stringify({ signedXdr: altered }),
    });
    expect(replay.status).toBe(409);
    expect((await f.store.listPayments(f.consumer)).find((item) => item.id === f.payment.id)?.status).toBe('Verified');
  });

  it('returns 202 for uncertainty and reconciles using the stored hash', async () => {
    const f = await fixture();
    submitMock.mockResolvedValue({ status: 'Verification pending', txHash: f.txHash, message: 'Mocked uncertain outcome.' });
    const response = await fetch(`${f.baseUrl}/payments/${f.payment.id}/stellar/submit`, {
      method: 'POST', headers: { authorization: `Bearer ${f.token}`, 'content-type': 'application/json' }, body: JSON.stringify({ signedXdr: f.transactionXdr }),
    });
    expect(response.status).toBe(202);
    expect((await response.json()).payment.status).toBe('Verification pending');
    reconcileMock.mockResolvedValue({ status: 'Verified', txHash: f.txHash, ledger: 456, message: 'Mocked canonical result.' });
    const reconciled = await fetch(`${f.baseUrl}/payments/${f.payment.id}/stellar/reconcile`, {
      method: 'POST', headers: { authorization: `Bearer ${f.token}` },
    });
    expect(reconciled.status).toBe(200);
    expect((await reconciled.json()).payment.status).toBe('Verified');
    expect(reconcileMock).toHaveBeenCalledWith(expect.objectContaining({ id: f.payment.id, stellarTxHash: f.txHash }));
  });

  it('does not allow a provider to submit a consumer payment', async () => {
    const f = await fixture();
    const provider = (await f.store.findUserById('demo-user-greengrid'))!;
    const response = await fetch(`${f.baseUrl}/payments/${f.payment.id}/stellar/submit`, {
      method: 'POST', headers: { authorization: `Bearer ${signSession(provider)}`, 'content-type': 'application/json' }, body: JSON.stringify({ signedXdr: f.transactionXdr }),
    });
    expect(response.status).toBe(403);
    expect(submitMock).not.toHaveBeenCalled();
  });
});

// Build a different validly signed envelope for the replay assertion. The source
// and payment are retained, but the fee changes the transaction hash.
function fixtureTransactionWithFee(payment: Payment, source: Keypair, fee: string): string {
  const transaction = new TransactionBuilder(new Account(source.publicKey(), '1'), { fee, networkPassphrase: Networks.TESTNET })
    .addOperation(Operation.payment({ destination: payment.stellarDestination!, asset: Asset.native(), amount: payment.amountAsset }))
    .addMemo(Memo.text(payment.stellarMemo!))
    .setTimeout(300)
    .build();
  transaction.sign(source);
  return transaction.toXDR();
}
