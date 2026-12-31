import express, { type NextFunction, type Request, type Response } from 'express';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Keypair, StrKey } from '@stellar/stellar-sdk';
import { DemoStore } from '../lib/demo-store';
import { DomainError } from '../lib/errors.js';
import { reconcileStellarPayment } from '../lib/stellar.js';
import {
  prepareSorobanPaymentReference, reconcileSorobanPayment, submitSorobanSignedInvocation,
  type PreparedSorobanPaymentReference, type SorobanOperationOutcome,
} from '../lib/soroban.js';
import { signSession } from '../middleware/auth.js';
import type { Payment, User } from '../types.js';
import { createApiRouter } from './api.js';

vi.mock('../lib/stellar', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/stellar')>();
  return { ...actual, reconcileStellarPayment: vi.fn() };
});
vi.mock('../lib/soroban', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/soroban')>();
  return {
    ...actual,
    prepareSorobanPaymentReference: vi.fn(),
    submitSorobanSignedInvocation: vi.fn(),
    reconcileSorobanPayment: vi.fn(),
    sorobanConfigStatus: vi.fn(() => ({ configured: true, writeConfigured: true, network: 'testnet', missing: [] })),
  };
});

const prepareMock = vi.mocked(prepareSorobanPaymentReference);
const submitMock = vi.mocked(submitSorobanSignedInvocation);
const reconcileSorobanMock = vi.mocked(reconcileSorobanPayment);
const reconcileHorizonMock = vi.mocked(reconcileStellarPayment);
const operator = Keypair.random();
const contractId = StrKey.encodeContract(new Uint8Array(32).fill(9));
const paymentHash = 'a'.repeat(64);
const invocationHash = 'b'.repeat(64);

interface Fixture { store: DemoStore; consumer: User; payment: Payment; baseUrl: string; token: string; }
let server: Server | undefined;

async function fixture(): Promise<Fixture> {
  const store = new DemoStore();
  const consumer = (await store.findUserById('demo-consumer'))!;
  const actor = (await store.findUserById('demo-user-greengrid'))!;
  await store.updateProviderWallet({ userId: 'demo-user-greengrid', actor, stellarPublicKey: Keypair.random().publicKey(), stellarNetwork: 'testnet' });
  let payment = await store.createStellarPayment({ consumer, requestId: 'demo-request-active', source: operator.publicKey(), amountAsset: '0.001' });
  payment = await store.updatePayment(payment.id, {
    status: 'Submitted', stellarTxHash: paymentHash, expectedStatus: 'Pending', expectedTxHash: null,
  });
  const app = express();
  app.use(express.json());
  app.use('/api', createApiRouter(store, { paymentFlowsEnabled: true }));
  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (error instanceof DomainError) return res.status(error.statusCode).json({ error: error.message });
    return res.status(500).json({ error: 'Test server error.' });
  });
  server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server!.once('listening', resolve));
  const address = server.address() as AddressInfo;
  return { store, consumer, payment, baseUrl: `http://127.0.0.1:${address.port}/api`, token: signSession(consumer) };
}

function prepared(payment: Payment): PreparedSorobanPaymentReference {
  return {
    reference: payment.stellarMemo!, contractId, paymentTxHash: paymentHash, invocationHash,
    source: operator.publicKey(), signedXdr: 'backend-signed-test-envelope', method: 'record_payment_reference',
    write: true, unsignedXdr: 'unsigned-test-envelope', networkPassphrase: 'Test SDF Network ; September 2015',
    requestedStatus: 'Submitted',
  };
}

function outcome(status: SorobanOperationOutcome['status'] = 'Verification pending'): SorobanOperationOutcome {
  return { status, invocationHash, message: `Mocked Soroban ${status}.`, retryable: status === 'Verification pending' };
}

beforeEach(() => { vi.clearAllMocks(); });
afterEach(async () => {
  if (!server) return;
  await new Promise<void>((resolve, reject) => server!.close((error) => error ? reject(error) : resolve()));
  server = undefined;
});

describe('Soroban payment API boundary (mocked RPC)', () => {
  it('persists pending state and retries the stored signed envelope without exposing it', async () => {
    const f = await fixture();
    prepareMock.mockResolvedValue(prepared(f.payment));
    submitMock.mockResolvedValueOnce(outcome()).mockResolvedValueOnce(outcome('Submitted'));
    const first = await fetch(`${f.baseUrl}/payments/${f.payment.id}/soroban/record`, {
      method: 'POST', headers: { authorization: `Bearer ${f.token}`, 'content-type': 'application/json' }, body: JSON.stringify({ status: 'Submitted' }),
    });
    expect(first.status).toBe(202);
    const firstBody = await first.json();
    expect(firstBody.payment.soroban.status).toBe('Verification pending');
    expect(JSON.stringify(firstBody)).not.toContain('backend-signed-test-envelope');
    expect(prepareMock).toHaveBeenCalledTimes(1);
    const historyResponse = await fetch(`${f.baseUrl}/payments/${f.payment.id}/soroban/invocations`, {
      headers: { authorization: `Bearer ${f.token}` },
    });
    expect(historyResponse.status).toBe(200);
    const historyBody = await historyResponse.json();
    expect(historyBody.invocations).toHaveLength(1);
    expect(historyBody.invocations[0].invocationHash).toBe(invocationHash);
    expect(historyBody.invocations[0].signedXdr).toBeUndefined();
    expect(JSON.stringify(historyBody)).not.toContain('backend-signed-test-envelope');

    const retry = await fetch(`${f.baseUrl}/payments/${f.payment.id}/soroban/record`, {
      method: 'POST', headers: { authorization: `Bearer ${f.token}`, 'content-type': 'application/json' }, body: JSON.stringify({ status: 'Submitted' }),
    });
    expect(retry.status).toBe(200);
    expect(prepareMock).toHaveBeenCalledTimes(1);
    expect(submitMock).toHaveBeenCalledTimes(2);
    expect(submitMock.mock.calls[1][0].signedXdr).toBe('backend-signed-test-envelope');
    expect((await f.store.listPayments(f.consumer)).find((item) => item.id === f.payment.id)?.soroban?.status).toBe('Submitted');
  });

  it('fails clearly when invocation preparation or authorization is unavailable', async () => {
    const f = await fixture();
    prepareMock.mockRejectedValue(new DomainError('Soroban authorization was rejected; no transaction was submitted.', 409));
    const response = await fetch(`${f.baseUrl}/payments/${f.payment.id}/soroban/record`, {
      method: 'POST', headers: { authorization: `Bearer ${f.token}`, 'content-type': 'application/json' }, body: JSON.stringify({ status: 'Submitted' }),
    });
    expect(response.status).toBe(409);
    expect(submitMock).not.toHaveBeenCalled();
    expect(await f.store.listSorobanInvocations(f.payment.id)).toHaveLength(0);
  });

  it('persists a direct admin verification outcome without reopening invocation history', async () => {
    const f = await fixture();
    const admin = (await f.store.findUserById('demo-admin'))!;
    prepareMock.mockResolvedValue({ ...prepared(f.payment), requestedStatus: 'Verified' });
    submitMock.mockResolvedValue(outcome('Verified'));
    reconcileHorizonMock.mockResolvedValue({ status: 'Verified', txHash: paymentHash, ledger: 456, message: 'Mocked Horizon proof.' });
    const response = await fetch(`${f.baseUrl}/payments/${f.payment.id}/soroban/record`, {
      method: 'POST', headers: { authorization: `Bearer ${signSession(admin)}`, 'content-type': 'application/json' }, body: JSON.stringify({ status: 'Verified' }),
    });
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.payment.soroban.status).toBe('Verified');
    const invocations = await f.store.listSorobanInvocations(f.payment.id);
    expect(invocations).toHaveLength(1);
    expect(invocations[0].status).toBe('Verified');
    expect(JSON.stringify(body)).not.toContain('backend-signed-test-envelope');
  });

  it('requires both Horizon and Soroban evidence for combined verification', async () => {
    const f = await fixture();
    await f.store.saveSorobanInvocation({
      paymentId: f.payment.id, reference: f.payment.stellarMemo!, contractId, invocationHash,
      paymentTxHash: paymentHash, operator: operator.publicKey(), signedXdr: 'backend-signed-test-envelope', status: 'Submitted',
    });
    await f.store.updateSorobanPayment(f.payment.id, {
      reference: f.payment.stellarMemo!, contractId, paymentTxHash: paymentHash, invocationHash,
      status: 'Submitted', expectedStatus: undefined,
    });
    reconcileHorizonMock.mockResolvedValue({ status: 'Verified', txHash: paymentHash, ledger: 456, message: 'Mocked Horizon proof.' });
    reconcileSorobanMock.mockResolvedValue({
      status: 'Verified', reference: f.payment.stellarMemo!, contractId, paymentTxHash: paymentHash,
      invocationHash, message: 'Mocked contract proof.',
    });
    const response = await fetch(`${f.baseUrl}/payments/${f.payment.id}/soroban/reconcile`, {
      method: 'POST', headers: { authorization: `Bearer ${f.token}` },
    });
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.verification.dualVerified).toBe(true);
    expect(body.payment.status).toBe('Verified');
    expect(JSON.stringify(body)).not.toContain('backend-signed-test-envelope');
  });
});
