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
  prepareStellarPayment, reconcileStellarPayment, stellarTransactionHash, submitAndVerifyStellarPayment,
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
    prepareStellarPayment: vi.fn(),
    submitAndVerifyStellarPayment: vi.fn(),
    reconcileStellarPayment: vi.fn(),
  };
});

const prepareMock = vi.mocked(prepareStellarPayment);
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
    const stored = (await f.store.listPayments(f.consumer)).find((item) => item.id === f.payment.id);
    expect(stored?.status).toBe('Verified');
    expect(stored?.amountNGN).toBe(f.payment.amountNGN);
    expect(stored?.stellarNgNPerXlm).toBe(f.payment.stellarNgNPerXlm);
    expect(stored?.stellarQuotedXlm).toBe(f.payment.stellarQuotedXlm);
    expect(stored?.stellarActualXlm).toBe(f.payment.amountAsset);
    expect(stored?.stellarNetworkFee).toBe('0.0000100');
    expect(stored?.stellarTxHash).toBe(f.txHash);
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

  it('retries an existing quoted submission after expiry and provider rotation', async () => {
    const f = await fixture();
    const paymentIdsBefore = (await f.store.listPayments(f.consumer)).map((item) => item.id).sort();
    submitMock.mockResolvedValueOnce({ status: 'Verification pending', txHash: f.txHash, message: 'Mocked uncertain outcome.' });
    const first = await fetch(`${f.baseUrl}/payments/${f.payment.id}/stellar/submit`, {
      method: 'POST', headers: { authorization: `Bearer ${f.token}`, 'content-type': 'application/json' }, body: JSON.stringify({ signedXdr: f.transactionXdr }),
    });
    expect(first.status).toBe(202);
    const profile = (await f.store.getProvider(f.payment.providerId))!;
    await f.store.updateProvider('demo-user-greengrid', { ...profile, stellarPublicKey: Keypair.random().publicKey() });
    submitMock.mockResolvedValueOnce({ status: 'Verified', txHash: f.txHash, ledger: 456, message: 'Mocked canonical result.' });
    const dateNow = vi.spyOn(Date, 'now').mockReturnValue(Date.parse(f.payment.stellarQuoteExpiresAt!) + 1);
    try {
      const retry = await fetch(`${f.baseUrl}/payments/${f.payment.id}/stellar/submit`, {
        method: 'POST', headers: { authorization: `Bearer ${f.token}`, 'content-type': 'application/json' }, body: JSON.stringify({ signedXdr: f.transactionXdr }),
      });
      expect(retry.status).toBe(200);
      expect((await retry.json()).payment.status).toBe('Verified');
    } finally { dateNow.mockRestore(); }
    expect(submitMock).toHaveBeenCalledTimes(2);
    expect((await f.store.listPayments(f.consumer)).map((item) => item.id).sort()).toEqual(paymentIdsBefore);
  });

  it('prepares, signs, submits and persists a direct provider payment without a request', async () => {
    const f = await fixture();
    let signedXdr = '';
    prepareMock.mockImplementation(async (payment: Payment) => {
      const transaction = new TransactionBuilder(new Account(f.source.publicKey(), '1'), { fee: '100', networkPassphrase: Networks.TESTNET })
        .addOperation(Operation.payment({ destination: payment.stellarDestination!, asset: Asset.native(), amount: payment.amountAsset }))
        .addMemo(Memo.text(payment.stellarMemo!))
        .setTimeout(300)
        .build();
      const unsignedXdr = transaction.toXDR();
      const txHash = stellarTransactionHash(transaction);
      transaction.sign(f.source);
      signedXdr = transaction.toXDR();
      return {
        paymentId: payment.id, unsignedXdr, txHash, network: 'testnet' as const,
        networkPassphrase: Networks.TESTNET, destination: payment.stellarDestination!, source: payment.stellarSource!,
        asset: 'XLM' as const, amount: payment.amountAsset, memo: payment.stellarMemo!,
      };
    });

    const preparedResponse = await fetch(`${f.baseUrl}/payments/stellar/prepare`, {
      method: 'POST', headers: { authorization: `Bearer ${f.token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ providerId: f.payment.providerId, source: f.source.publicKey(), amountAsset: '1' }),
    });
    expect(preparedResponse.status).toBe(200);
    const preparedBody = await preparedResponse.json();
    expect(preparedBody.payment.paymentType).toBe('direct');
    expect(preparedBody.payment.requestId).toBeUndefined();
    expect(preparedBody.payment.amountNGN).toBeNull();
    expect(preparedBody.destination).toBe(f.payment.stellarDestination);
    expect(prepareMock).toHaveBeenCalledWith(expect.objectContaining({
      providerId: f.payment.providerId, stellarDestination: f.payment.stellarDestination,
    }));
    expect(prepareMock.mock.calls[0][0].requestId).toBeUndefined();

    submitMock.mockResolvedValue({ status: 'Verified', txHash: preparedBody.txHash, ledger: 456, message: 'Direct payment verified.' });
    const submittedResponse = await fetch(`${f.baseUrl}/payments/${preparedBody.payment.id}/stellar/submit`, {
      method: 'POST', headers: { authorization: `Bearer ${f.token}`, 'content-type': 'application/json' }, body: JSON.stringify({ signedXdr }),
    });
    expect(submittedResponse.status).toBe(200);
    expect((await submittedResponse.json()).payment.status).toBe('Verified');
    const stored = (await f.store.listPayments(f.consumer)).find((item) => item.id === preparedBody.payment.id);
    expect(stored?.status).toBe('Verified');
    expect(stored?.stellarTxHash).toBe(preparedBody.txHash);
    expect(stored?.requestId).toBeUndefined();
  });

  it('rejects ambiguous routing and browser-supplied destinations before preparation', async () => {
    const f = await fixture();
    const response = await fetch(`${f.baseUrl}/payments/stellar/prepare`, {
      method: 'POST', headers: { authorization: `Bearer ${f.token}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        requestId: f.payment.requestId, providerId: f.payment.providerId, source: f.source.publicKey(), amountAsset: '1',
        destination: Keypair.random().publicKey(),
      }),
    });
    expect(response.status).toBe(400);
    expect(prepareMock).not.toHaveBeenCalled();
    expect(submitMock).not.toHaveBeenCalled();
  });

  it('rejects a direct submission after the provider destination rotates', async () => {
    const f = await fixture();
    const direct = await f.store.createDirectStellarPayment({
      consumer: f.consumer, providerId: f.payment.providerId, source: f.source.publicKey(), amountAsset: '1',
    });
    const transaction = new TransactionBuilder(new Account(f.source.publicKey(), '1'), { fee: '100', networkPassphrase: Networks.TESTNET })
      .addOperation(Operation.payment({ destination: direct.stellarDestination!, asset: Asset.native(), amount: direct.amountAsset }))
      .addMemo(Memo.text(direct.stellarMemo!)).setTimeout(300).build();
    transaction.sign(f.source);
    const txHash = stellarTransactionHash(transaction);
    await f.store.updatePayment(direct.id, { status: 'Pending', stellarPreparedHash: txHash, expectedStatus: 'Pending', expectedTxHash: null });
    const profile = (await f.store.getProvider(f.payment.providerId))!;
    await f.store.updateProvider('demo-user-greengrid', { ...profile, stellarPublicKey: Keypair.random().publicKey() });

    const response = await fetch(`${f.baseUrl}/payments/${direct.id}/stellar/submit`, {
      method: 'POST', headers: { authorization: `Bearer ${f.token}`, 'content-type': 'application/json' }, body: JSON.stringify({ signedXdr: transaction.toXDR() }),
    });
    expect(response.status).toBe(409);
    expect(submitMock).not.toHaveBeenCalled();
    expect((await f.store.listPayments(f.consumer)).find((item) => item.id === direct.id)?.status).toBe('Pending');
  });

  it('rejects missing and invalid configured destinations through the direct API', async () => {
    const f = await fixture();
    const profile = (await f.store.getProvider(f.payment.providerId))!;
    for (const stellarPublicKey of [undefined, 'not-a-stellar-public-key']) {
      await f.store.updateProvider('demo-user-greengrid', { ...profile, stellarPublicKey });
      const response = await fetch(`${f.baseUrl}/payments/stellar/prepare`, {
        method: 'POST', headers: { authorization: `Bearer ${f.token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ providerId: f.payment.providerId, source: f.source.publicKey(), amountAsset: '1' }),
      });
      expect(response.status).toBe(409);
    }
    expect(prepareMock).not.toHaveBeenCalled();
    expect(submitMock).not.toHaveBeenCalled();
  });

  it('issues a backend NGN quote and prepares the exact quoted amount and routing', async () => {
    const f = await fixture();
    prepareMock.mockImplementation(async (payment: Payment) => {
      const transaction = new TransactionBuilder(new Account(f.source.publicKey(), '1'), { fee: '100', networkPassphrase: Networks.TESTNET })
        .addOperation(Operation.payment({ destination: payment.stellarDestination!, asset: Asset.native(), amount: payment.amountAsset }))
        .addMemo(Memo.text(payment.stellarMemo!)).setTimeout(300).build();
      return {
        paymentId: payment.id, unsignedXdr: transaction.toXDR(), txHash: stellarTransactionHash(transaction),
        network: 'testnet' as const, networkPassphrase: Networks.TESTNET,
        destination: payment.stellarDestination!, source: payment.stellarSource!, asset: 'XLM' as const,
        amount: payment.amountAsset, memo: payment.stellarMemo!, networkFee: '0.0000100', networkFeeStroops: '100',
      };
    });
    const quoteResponse = await fetch(`${f.baseUrl}/payments/stellar/quote`, {
      method: 'POST', headers: { authorization: `Bearer ${f.token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ requestId: f.payment.requestId, source: f.source.publicKey() }),
    });
    expect(quoteResponse.status).toBe(201);
    const quoteBody = await quoteResponse.json();
    expect(quoteBody.quote.demonstrationOnly).toBe(true);
    expect(quoteBody.quote.amountXlm).toMatch(/^\d+\.\d{7}$/);
    expect(Date.parse(quoteBody.quote.expiresAt)).toBeGreaterThan(Date.now());

    const preparedResponse = await fetch(`${f.baseUrl}/payments/stellar/prepare`, {
      method: 'POST', headers: { authorization: `Bearer ${f.token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ requestId: f.payment.requestId, source: f.source.publicKey(), quoteId: quoteBody.quoteId }),
    });
    expect(preparedResponse.status).toBe(200);
    const preparedBody = await preparedResponse.json();
    expect(preparedBody.amountXlm).toBe(quoteBody.quote.amountXlm);
    expect(preparedBody.payment.amountAsset).toBe(quoteBody.quote.amountXlm);
    expect(preparedBody.payment.stellarQuoteId).toBe(quoteBody.quoteId);
    expect(preparedBody.source).toBe(f.source.publicKey());
    expect(preparedBody.destination).toBe(quoteBody.quote.destination);
  });

  it('creates a fresh quote instead of reusing an expired pending preparation', async () => {
    const f = await fixture();
    prepareMock.mockImplementation(async (payment: Payment) => {
      const transaction = new TransactionBuilder(new Account(f.source.publicKey(), '1'), { fee: '100', networkPassphrase: Networks.TESTNET })
        .addOperation(Operation.payment({ destination: payment.stellarDestination!, asset: Asset.native(), amount: payment.amountAsset }))
        .addMemo(Memo.text(payment.stellarMemo!)).setTimeout(300).build();
      return {
        paymentId: payment.id, unsignedXdr: transaction.toXDR(), txHash: stellarTransactionHash(transaction),
        network: 'testnet' as const, networkPassphrase: Networks.TESTNET,
        destination: payment.stellarDestination!, source: payment.stellarSource!, asset: 'XLM' as const,
        amount: payment.amountAsset, memo: payment.stellarMemo!, networkFee: '0.0000100', networkFeeStroops: '100',
      };
    });
    const dateNow = vi.spyOn(Date, 'now').mockReturnValue(Date.parse(f.payment.stellarQuoteExpiresAt!) + 1);
    try {
      const response = await fetch(`${f.baseUrl}/payments/stellar/prepare`, {
        method: 'POST', headers: { authorization: `Bearer ${f.token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ requestId: f.payment.requestId, source: f.source.publicKey() }),
      });
      expect(response.status).toBe(200);
      const body = await response.json();
      expect(body.payment.id).not.toBe(f.payment.id);
      expect(body.quoteId).not.toBe(f.payment.stellarQuoteId);
    } finally { dateNow.mockRestore(); }
  });

  it('rejects re-preparation after the request is no longer accepted or active', async () => {
    const f = await fixture();
    await f.store.transitionRequest('demo-request-active', 'Cancelled', f.consumer);
    const response = await fetch(`${f.baseUrl}/payments/stellar/prepare`, {
      method: 'POST', headers: { authorization: `Bearer ${f.token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ requestId: f.payment.requestId, source: f.source.publicKey() }),
    });
    expect(response.status).toBe(409);
    expect(prepareMock).not.toHaveBeenCalled();
  });

  it('rejects modified and expired quotes before network submission', async () => {
    const f = await fixture();
    const modified = await fetch(`${f.baseUrl}/payments/${f.payment.id}/stellar/submit`, {
      method: 'POST', headers: { authorization: `Bearer ${f.token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ signedXdr: f.transactionXdr, quoteId: 'quote-modified' }),
    });
    expect(modified.status).toBe(409);
    expect(submitMock).not.toHaveBeenCalled();

    const dateNow = vi.spyOn(Date, 'now').mockReturnValue(Date.parse(f.payment.stellarQuoteExpiresAt!) + 1);
    try {
      const expired = await fetch(`${f.baseUrl}/payments/${f.payment.id}/stellar/submit`, {
        method: 'POST', headers: { authorization: `Bearer ${f.token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ signedXdr: f.transactionXdr, quoteId: f.payment.stellarQuoteId }),
      });
      expect(expired.status).toBe(410);
      expect(submitMock).not.toHaveBeenCalled();
    } finally {
      dateNow.mockRestore();
    }
  });

  it('rejects a signed transaction amount that differs from the quote', async () => {
    const f = await fixture();
    const differentAmount = f.payment.amountAsset === '2.0000000' ? '3.0000000' : '2.0000000';
    const altered = new TransactionBuilder(new Account(f.source.publicKey(), '1'), { fee: '100', networkPassphrase: Networks.TESTNET })
      .addOperation(Operation.payment({ destination: f.payment.stellarDestination!, asset: Asset.native(), amount: differentAmount }))
      .addMemo(Memo.text(f.payment.stellarMemo!)).setTimeout(300).build();
    altered.sign(f.source);
    const response = await fetch(`${f.baseUrl}/payments/${f.payment.id}/stellar/submit`, {
      method: 'POST', headers: { authorization: `Bearer ${f.token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ signedXdr: altered.toXDR(), quoteId: f.payment.stellarQuoteId }),
    });
    expect(response.status).toBe(400);
    expect(submitMock).not.toHaveBeenCalled();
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
