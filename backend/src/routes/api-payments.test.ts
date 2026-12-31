import express, { type NextFunction, type Request, type Response } from 'express';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  Account, Asset, Keypair, Memo, Networks, Operation, TransactionBuilder,
} from '@stellar/stellar-sdk';
import { DemoStore } from '../lib/demo-store';
import { TESTNET_DEMO_PLAN_ID, TESTNET_DEMO_PROVIDER_ID } from '../lib/demo-records';
import { DomainError } from '../lib/errors';
import {
  prepareStellarPayment, reconcileStellarPayment, stellarTransactionHash, submitAndVerifyStellarPayment,
} from '../lib/stellar';
import { signSession } from '../middleware/auth';
import { hashPassword } from '../lib/passwords';
import { TESTNET_DEMO_RECEIVER } from '../lib/stellar';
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

async function fixture(paymentFlowsEnabled = true): Promise<Fixture> {
  const store = new DemoStore();
  const consumer = (await store.findUserById('demo-consumer'))!;
  const source = Keypair.random();
  const actor = (await store.findUserById('demo-user-greengrid'))!;
  await store.updateProviderWallet({ userId: 'demo-user-greengrid', actor, stellarPublicKey: Keypair.random().publicKey(), stellarNetwork: 'testnet' });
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
  app.use('/api', createApiRouter(store, { paymentFlowsEnabled }));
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
  if (server) await new Promise<void>((resolve, reject) => server!.close((error) => error ? reject(error) : resolve()));
  server = undefined;
  vi.unstubAllEnvs();
});

describe('payment API submission boundary (mocked network)', () => {
  it('rejects payment creation while payment flows are paused by default', async () => {
    const f = await fixture(false);
    const before = await f.store.listPayments(f.consumer);
    const response = await fetch(`${f.baseUrl}/payments/stellar/prepare`, {
      method: 'POST', headers: { authorization: `Bearer ${f.token}`, 'content-type': 'application/json' },
      body: JSON.stringify({}),
    });
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: 'Payment flows are temporarily paused.' });
    expect(await f.store.listPayments(f.consumer)).toHaveLength(before.length);
  });

  it('keeps provider discovery and public account creation paused by default', async () => {
    const f = await fixture(false);
    const listings = await fetch(`${f.baseUrl}/providers`);
    expect(listings.status).toBe(503);
    expect(await listings.json()).toEqual({ error: 'Public provider discovery is temporarily paused.' });

    const registration = await fetch(`${f.baseUrl}/auth/register`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Visitor', email: 'visitor@example.test', password: 'not-used', role: 'consumer' }),
    });
    expect(registration.status).toBe(503);
    expect(await registration.json()).toEqual({ error: 'Public consumer and provider accounts are currently unavailable.' });

    const signupPage = await fetch(`${f.baseUrl}/auth/register`, { redirect: 'manual' });
    expect(signupPage.status).toBe(302);
    expect(signupPage.headers.get('location')).toBe('https://powercircle.vercel.app/energy-planner');

    const password = 'long-test-password';
    const passwordHash = await hashPassword(password);
    await f.store.createUser({ name: 'Consumer', email: 'consumer-pause@example.test', passwordHash, role: 'consumer' });
    const consumerLogin = await fetch(`${f.baseUrl}/auth/login`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'consumer-pause@example.test', password }),
    });
    expect(consumerLogin.status).toBe(403);
    expect(await consumerLogin.json()).toEqual({ error: 'Consumer and provider sign-in is currently unavailable.' });

    await f.store.createUser({ name: 'Reviewer', email: 'reviewer@example.test', passwordHash, role: 'admin' });
    const reviewerLogin = await fetch(`${f.baseUrl}/auth/login`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'reviewer@example.test', password }),
    });
    expect(reviewerLogin.status).toBe(200);
    expect((await reviewerLogin.json()).user.role).toBe('admin');
  });

  it('returns an indicative NGN estimate for a manually chosen XLM amount without creating a payment', async () => {
    const f = await fixture();
    vi.stubEnv('NGN_PER_XLM', '1500.00');
    const before = await f.store.listPayments(f.consumer);
    const response = await fetch(`${f.baseUrl}/payments/stellar/estimate`, {
      method: 'POST', headers: { authorization: `Bearer ${f.token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ amountXlm: '0.75' }),
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      amountXlm: '0.75', amountNgnEstimate: '1125.00', ngnPerXlm: '1500.00', demonstrationOnly: true,
    });
    expect(await f.store.listPayments(f.consumer)).toHaveLength(before.length);
  });

  it('includes a current demo-rate equivalent in unpriced XLM payment history', async () => {
    const f = await fixture();
    vi.stubEnv('NGN_PER_XLM', '1500.00');
    const direct = await f.store.createDirectStellarPayment({
      consumer: f.consumer, providerId: TESTNET_DEMO_PROVIDER_ID, source: f.source.publicKey(), amountAsset: '0.75',
    });
    expect(direct.stellarNgNPerXlm).toBeUndefined();
    const response = await fetch(`${f.baseUrl}/payments`, { headers: { authorization: `Bearer ${f.token}` } });
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.payments.find((payment: Payment) => payment.id === direct.id)).toMatchObject({
      stellarNgnEstimate: '1125.00', stellarNgnEstimateRate: '1500.00', stellarNgnEstimateRateBasis: 'current demo rate',
    });
  });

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

  it('queues a Horizon refresh that overlaps payment submission instead of returning a processing conflict', async () => {
    const f = await fixture();
    await f.store.updatePayment(f.payment.id, {
      status: 'Submitted', stellarTxHash: f.txHash, expectedStatus: 'Pending', expectedTxHash: null,
    });
    let releaseFirst!: () => void;
    const firstCheckGate = new Promise<void>((resolve) => { releaseFirst = resolve; });
    reconcileMock
      .mockImplementationOnce(async () => {
        await firstCheckGate;
        return { status: 'Verification pending', txHash: f.txHash, message: 'Still not indexed by Horizon.' };
      })
      .mockResolvedValueOnce({ status: 'Verified', txHash: f.txHash, ledger: 458, message: 'Horizon found the transaction.' });
    const request = () => fetch(`${f.baseUrl}/payments/${f.payment.id}/stellar/reconcile`, {
      method: 'POST', headers: { authorization: `Bearer ${f.token}` },
    });
    const firstRequest = request();
    await vi.waitFor(() => expect(reconcileMock).toHaveBeenCalledTimes(1));
    const secondRequest = request();
    await new Promise((resolve) => setTimeout(resolve, 10));
    releaseFirst();
    const [first, second] = await Promise.all([firstRequest, secondRequest]);
    expect(first.status).toBe(202);
    expect(second.status).toBe(200);
    expect((await second.json()).payment).toMatchObject({ status: 'Verified', ledger: 458 });
    expect(reconcileMock).toHaveBeenCalledTimes(2);
  });

  it('records a canonical Horizon failure instead of leaving the payment pending', async () => {
    const f = await fixture();
    await f.store.updatePayment(f.payment.id, {
      status: 'Submitted', stellarTxHash: f.txHash, expectedStatus: 'Pending', expectedTxHash: null,
    });
    reconcileMock.mockResolvedValue({ status: 'Failed', txHash: f.txHash, ledger: 457, message: 'Horizon confirms this Testnet transaction failed.' });
    const response = await fetch(`${f.baseUrl}/payments/${f.payment.id}/stellar/reconcile`, {
      method: 'POST', headers: { authorization: `Bearer ${f.token}` },
    });
    expect(response.status).toBe(200);
    expect((await response.json()).payment).toMatchObject({ status: 'Failed', stellarTxHash: f.txHash, ledger: 457 });
  });

  it('retries an existing quoted submission after expiry and provider rotation', async () => {
    const f = await fixture();
    const paymentIdsBefore = (await f.store.listPayments(f.consumer)).map((item) => item.id).sort();
    submitMock.mockResolvedValueOnce({ status: 'Verification pending', txHash: f.txHash, message: 'Mocked uncertain outcome.' });
    const first = await fetch(`${f.baseUrl}/payments/${f.payment.id}/stellar/submit`, {
      method: 'POST', headers: { authorization: `Bearer ${f.token}`, 'content-type': 'application/json' }, body: JSON.stringify({ signedXdr: f.transactionXdr }),
    });
    expect(first.status).toBe(202);
    const actor = (await f.store.findUserById('demo-user-greengrid'))!;
    await f.store.updateProviderWallet({ userId: 'demo-user-greengrid', actor, stellarPublicKey: Keypair.random().publicKey(), stellarNetwork: 'testnet' });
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

  it('prepares and submits a consumer-chosen XLM transfer for an unavailable unpriced provider listing', async () => {
    const f = await fixture();
    const createdProvider = await f.store.createUser({
      name: 'Unpriced Pending Provider', email: 'pending-transfer@example.test', passwordHash: 'test', role: 'provider',
      provider: {
        name: 'Unpriced Pending Provider', description: 'A pending provider listing with no plan or price.', category: 'Solar',
        serviceAreas: [{ state: 'Lagos', cities: ['Ikeja'] }], residential: true, commercial: true,
        available: false, regulatoryNote: 'Pending verification; this is a Testnet transfer demonstration only.',
      },
    });
    let provider = (await f.store.getProviderByUser(createdProvider.id))!;
    expect(provider.available).toBe(false);
    expect(provider.plans).toHaveLength(0);
    const configuredRecipient = Keypair.random().publicKey();
    provider = await f.store.updateProviderWallet({ providerId: provider.id, actor: createdProvider, stellarPublicKey: configuredRecipient, stellarNetwork: 'testnet' });
    const amount = '0.75';
    let signedEnvelope = '';
    let preparedHash = '';
    prepareMock.mockImplementation(async (payment) => {
      const transaction = new TransactionBuilder(new Account(f.source.publicKey(), '1'), { fee: '100', networkPassphrase: Networks.TESTNET })
        .addOperation(Operation.payment({ destination: payment.stellarDestination!, asset: Asset.native(), amount: payment.amountAsset }))
        .addMemo(Memo.text(payment.stellarMemo!)).setTimeout(300).build();
      const unsignedXdr = transaction.toXDR();
      const txHash = stellarTransactionHash(transaction);
      preparedHash = txHash;
      transaction.sign(f.source);
      signedEnvelope = transaction.toXDR();
      return {
        paymentId: payment.id, unsignedXdr, txHash,
        network: 'testnet', networkPassphrase: Networks.TESTNET, destination: payment.stellarDestination!,
        source: payment.stellarSource!, asset: 'XLM', amount: payment.amountAsset, memo: payment.stellarMemo!,
        networkFee: '0.0000100', networkFeeStroops: '100',
      };
    });
    submitMock.mockImplementation(async () => ({ status: 'Verified', txHash: preparedHash, ledger: 456, message: 'Testnet transfer independently checked.' }));

    const preparedResponse = await fetch(`${f.baseUrl}/payments/stellar/prepare`, {
      method: 'POST', headers: { authorization: `Bearer ${f.token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ providerId: provider.id, source: f.source.publicKey(), amountAsset: amount }),
    });
    expect(preparedResponse.status).toBe(200);
    const prepared = await preparedResponse.json();
    expect(prepared.payment).toMatchObject({
      providerId: provider.id, paymentType: 'direct', amountNGN: null,
      amountAsset: '0.7500000', stellarDestination: configuredRecipient,
    });
    expect(prepared.payment).not.toHaveProperty('planId');
    expect(prepared.destination).toBe(configuredRecipient);

    const submitted = await fetch(`${f.baseUrl}/payments/${prepared.paymentId}/stellar/submit`, {
      method: 'POST', headers: { authorization: `Bearer ${f.token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ signedXdr: signedEnvelope }),
    });
    expect(submitted.status, await submitted.clone().text()).toBe(200);
    const body = await submitted.json();
    expect(body.payment).toMatchObject({ providerId: provider.id, amountAsset: '0.7500000', amountNGN: null, status: 'Verified' });
  });

  it('prepares, signs, submits and persists a quoted direct plan payment without a request', async () => {
    const f = await fixture();
    const planId = 'demo-plan-greengrid-monthly';
    const quote = await f.store.createStellarQuote({ consumer: f.consumer, providerId: f.payment.providerId, planId, source: f.source.publicKey() });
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
        networkFee: '0.0000100', networkFeeStroops: '100',
      };
    });

    const preparedResponse = await fetch(`${f.baseUrl}/payments/stellar/prepare`, {
      method: 'POST', headers: { authorization: `Bearer ${f.token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ providerId: f.payment.providerId, planId, quoteId: quote.quoteId, source: f.source.publicKey() }),
    });
    expect(preparedResponse.status).toBe(200);
    const preparedBody = await preparedResponse.json();
    expect(preparedBody.payment.paymentType).toBe('direct');
    expect(preparedBody.payment.requestId).toBeUndefined();
    expect(preparedBody.payment.planId).toBe(planId);
    expect(preparedBody.payment.amountNGN).toBe(quote.amountNGN);
    expect(preparedBody.payment.amountAsset).toBe(quote.amountXlm);
    expect(preparedBody.destination).toBe(quote.destination);
    expect(prepareMock).toHaveBeenCalledWith(expect.objectContaining({
      providerId: f.payment.providerId, planId, stellarDestination: quote.destination,
    }));
    expect(prepareMock.mock.calls[0][0].requestId).toBeUndefined();

    submitMock.mockResolvedValue({ status: 'Verified', txHash: preparedBody.txHash, ledger: 456, message: 'Direct payment verified.' });
    const submittedResponse = await fetch(`${f.baseUrl}/payments/${preparedBody.payment.id}/stellar/submit`, {
      method: 'POST', headers: { authorization: `Bearer ${f.token}`, 'content-type': 'application/json' }, body: JSON.stringify({ signedXdr, quoteId: quote.quoteId }),
    });
    expect(submittedResponse.status).toBe(200);
    expect((await submittedResponse.json()).payment.status).toBe('Verified');
    const stored = (await f.store.listPayments(f.consumer)).find((item) => item.id === preparedBody.payment.id);
    expect(stored?.status).toBe('Verified');
    expect(stored?.stellarTxHash).toBe(preparedBody.txHash);
    expect(stored?.requestId).toBeUndefined();
  });

  it('prepares and verifies the labelled Testnet demo plan with a connected consumer wallet', async () => {
    const f = await fixture();
    const testnetDestination = TESTNET_DEMO_RECEIVER;
    const testnetActor = (await f.store.findUserById('demo-admin'))!;
    await f.store.updateProviderWallet({ providerId: TESTNET_DEMO_PROVIDER_ID, actor: testnetActor, stellarPublicKey: testnetDestination, stellarNetwork: 'testnet' });
    const request = await f.store.createRequest({
      consumer: f.consumer, providerId: TESTNET_DEMO_PROVIDER_ID, planId: TESTNET_DEMO_PLAN_ID,
      state: 'Testnet demonstration', city: 'No physical service area', address: 'Testnet demonstration only',
    });
    expect(request.testnetDemo).toBe(true);
    let signedXdr = '';
    prepareMock.mockImplementation(async (payment: Payment) => {
      const transaction = new TransactionBuilder(new Account(f.source.publicKey(), '1'), { fee: '100', networkPassphrase: Networks.TESTNET })
        .addOperation(Operation.payment({ destination: payment.stellarDestination!, asset: Asset.native(), amount: payment.amountAsset }))
        .addMemo(Memo.text(payment.stellarMemo!)).setTimeout(300).build();
      const unsignedXdr = transaction.toXDR();
      const txHash = stellarTransactionHash(transaction);
      transaction.sign(f.source);
      signedXdr = transaction.toXDR();
      return {
        paymentId: payment.id, unsignedXdr, txHash, network: 'testnet' as const,
        networkPassphrase: Networks.TESTNET, destination: payment.stellarDestination!, source: payment.stellarSource!,
        asset: 'XLM' as const, amount: payment.amountAsset, memo: payment.stellarMemo!,
        networkFee: '0.0000100', networkFeeStroops: '100',
      };
    });

    // The source is a random connected-wallet fixture, never the supplied
    // consumer address. Only the Horizon boundary is mocked.
    const quoteResponse = await fetch(`${f.baseUrl}/payments/stellar/quote`, {
      method: 'POST', headers: { authorization: `Bearer ${f.token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ requestId: request.id, source: f.source.publicKey() }),
    });
    expect(quoteResponse.status).toBe(201);
    const quoteBody = await quoteResponse.json();
    expect(quoteBody.quote.source).toBe(f.source.publicKey());
    expect(quoteBody.quote.destination).toBe(testnetDestination);
    expect(quoteBody.quote.amountNGN).toBe(5000);
    expect(quoteBody.quote.demonstrationOnly).toBe(true);

    const preparedResponse = await fetch(`${f.baseUrl}/payments/stellar/prepare`, {
      method: 'POST', headers: { authorization: `Bearer ${f.token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ requestId: request.id, source: f.source.publicKey(), quoteId: quoteBody.quoteId }),
    });
    expect(preparedResponse.status).toBe(200);
    const preparedBody = await preparedResponse.json();
    expect(preparedBody.source).toBe(f.source.publicKey());
    expect(preparedBody.destination).toBe(testnetDestination);
    expect(preparedBody.payment.providerTestnetDemo).toBe(true);
    expect(preparedBody.payment.amountNGN).toBe(5000);

    submitMock.mockResolvedValue({ status: 'Verified', txHash: preparedBody.txHash, ledger: 457, message: 'Mocked Horizon verification.' });
    const submittedResponse = await fetch(`${f.baseUrl}/payments/${preparedBody.payment.id}/stellar/submit`, {
      method: 'POST', headers: { authorization: `Bearer ${f.token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ signedXdr, quoteId: quoteBody.quoteId }),
    });
    expect(submittedResponse.status).toBe(200);
    const submittedBody = await submittedResponse.json();
    expect(submittedBody.payment.status).toBe('Verified');
    expect(submittedBody.payment.stellarSource).toBe(f.source.publicKey());
    expect(submittedBody.payment.stellarDestination).toBe(testnetDestination);
    expect(submittedBody.payment.providerTestnetDemo).toBe(true);
    expect(submitMock).toHaveBeenCalledWith(expect.objectContaining({ status: 'Submitted' }), signedXdr);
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

  it('rejects a prepared transfer if the configured provider wallet rotates before submission', async () => {
    const f = await fixture();
    const planId = 'demo-plan-greengrid-monthly';
    const quote = await f.store.createStellarQuote({ consumer: f.consumer, providerId: f.payment.providerId, planId, source: f.source.publicKey() });
    const direct = await f.store.createDirectStellarPayment({
      consumer: f.consumer, providerId: f.payment.providerId, planId, source: f.source.publicKey(), quote,
    });
    const transaction = new TransactionBuilder(new Account(f.source.publicKey(), '1'), { fee: '100', networkPassphrase: Networks.TESTNET })
      .addOperation(Operation.payment({ destination: direct.stellarDestination!, asset: Asset.native(), amount: direct.amountAsset }))
      .addMemo(Memo.text(direct.stellarMemo!)).setTimeout(300).build();
    transaction.sign(f.source);
    const txHash = stellarTransactionHash(transaction);
    await f.store.updatePayment(direct.id, { status: 'Pending', stellarPreparedHash: txHash, expectedStatus: 'Pending', expectedTxHash: null });
    const actor = (await f.store.findUserById('demo-user-greengrid'))!;
    await f.store.updateProviderWallet({ userId: 'demo-user-greengrid', actor, stellarPublicKey: Keypair.random().publicKey(), stellarNetwork: 'testnet' });

    submitMock.mockResolvedValue({ status: 'Verified', txHash, ledger: 458, message: 'Mocked canonical Horizon result.' });
    const response = await fetch(`${f.baseUrl}/payments/${direct.id}/stellar/submit`, {
      method: 'POST', headers: { authorization: `Bearer ${f.token}`, 'content-type': 'application/json' }, body: JSON.stringify({ signedXdr: transaction.toXDR() }),
    });
    expect(response.status).toBe(409);
    expect(submitMock).not.toHaveBeenCalled();
    expect((await f.store.listPayments(f.consumer)).find((item) => item.id === direct.id)?.status).toBe('Pending');
  });

  it('allows the shared recipient without provider wallets but rejects malformed wallet updates through the API', async () => {
    const f = await fixture();
    const planId = 'demo-plan-greengrid-monthly';
    const actor = (await f.store.findUserById('demo-user-greengrid'))!;
    await f.store.updateProviderWallet({ userId: 'demo-user-greengrid', actor, stellarPublicKey: '', stellarNetwork: 'testnet' });
    const quote = await f.store.createStellarQuote({ consumer: f.consumer, providerId: f.payment.providerId, planId, source: f.source.publicKey() });
    const response = await fetch(`${f.baseUrl}/payments/stellar/prepare`, {
      method: 'POST', headers: { authorization: `Bearer ${f.token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ providerId: f.payment.providerId, planId, quoteId: quote.quoteId, source: f.source.publicKey() }),
    });
    expect(response.status).toBe(200);

    const malformed = await fetch(`${f.baseUrl}/provider/me/wallet`, {
      method: 'PATCH', headers: { authorization: `Bearer ${signSession(actor)}`, 'content-type': 'application/json' },
      body: JSON.stringify({ stellarPublicKey: 'not-a-stellar-public-key', stellarNetwork: 'testnet' }),
    });
    expect(malformed.status).toBe(400);
    expect(prepareMock).toHaveBeenCalledOnce();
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
