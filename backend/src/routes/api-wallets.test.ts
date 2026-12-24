import express, { type NextFunction, type Request, type Response } from 'express';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { randomBytes } from 'node:crypto';
import { Keypair, Networks, TransactionBuilder } from '@stellar/stellar-sdk';
import { afterEach, describe, expect, it } from 'vitest';
import { DemoStore } from '../lib/demo-store';
import { DomainError } from '../lib/errors';
import { PrismaStore } from '../lib/prisma-store';
import type { Store } from '../types';
import { signSession } from '../middleware/auth';
import { createApiRouter } from './api';

let server: Server | undefined;
async function startApi(store: Store): Promise<string> {
  const app = express(); app.use(express.json()); app.use('/api', createApiRouter(store));
  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (error instanceof DomainError) return res.status(error.statusCode).json({ error: error.message });
    return res.status(500).json({ error: 'Test server error.' });
  });
  server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server!.once('listening', resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
}
afterEach(async () => {
  if (server) await new Promise<void>((resolve, reject) => server!.close((error) => error ? reject(error) : resolve()));
  server = undefined;
  delete process.env.PROVIDER_OWNER_SETUP_TOKEN;
  delete process.env.ADMIN_SETUP_TOKEN;
  delete process.env.ADMIN_SETUP_EMAIL;
});

function transactionalDb(db: any) {
  db.$transaction = (callback: (tx: any) => unknown) => callback(db);
  return db;
}

async function post<T>(base: string, path: string, body: unknown, token?: string) {
  const response = await fetch(`${base}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });
  return { response, data: await response.json() as T };
}

describe('authentication before shared-account migrations are present', () => {
  it('registers and signs in consumers without selecting the new ProviderAccount relation', async () => {
    const users = new Map<string, any>();
    let userSequence = 0;
    const db: any = {
      user: {
        findUnique: async ({ where, select }: any) => {
          if (select?.providerAccount) throw new Error('ProviderAccount relation is absent from this database schema.');
          const record = users.get(where.email ?? [...users.values()].find((item) => item.id === where.id)?.email);
          return record ? { ...record, consumerProfile: record.consumerProfile, providerProfile: null } : null;
        },
        create: async ({ data }: any) => {
          const record = { id: `consumer-${++userSequence}`, ...data, createdAt: new Date(), consumerProfile: { state: 'Lagos', city: 'Ikeja' } };
          users.set(record.email, record);
          return record;
        },
      },
      auditLog: { create: async () => ({}) },
    };
    const base = await startApi(new PrismaStore(transactionalDb(db)));
    const password = randomBytes(24).toString('base64url');
    const registration = await post<{ user: { email: string; role: string } }>(base, '/auth/register', {
      name: 'First Consumer', email: 'fnwakor@gmail.com', password, role: 'consumer', state: 'Lagos', city: 'Ikeja',
    });
    expect(registration.response.status).toBe(201);
    expect(registration.data.user).toMatchObject({ email: 'fnwakor@gmail.com', role: 'consumer' });
    const login = await post<{ user: { email: string; role: string }; token: string }>(base, '/auth/login', { email: 'fnwakor@gmail.com', password });
    expect(login.response.status).toBe(200);
    expect(login.data.user).toMatchObject({ email: 'fnwakor@gmail.com', role: 'consumer' });
    const session = await fetch(`${base}/auth/me`, { headers: { authorization: `Bearer ${login.data.token}` } });
    expect(session.status).toBe(200);
  });
});

describe('consumer wallet ownership and persistence', () => {
  it('connects, switches, disconnects and isolates wallets per consumer', async () => {
    const store = new DemoStore();
    const first = await store.createUser({ name: 'Consumer One', email: 'one@example.test', passwordHash: 'unused-test-hash', role: 'consumer', state: 'Lagos', city: 'Lagos' });
    const second = await store.createUser({ name: 'Consumer Two', email: 'two@example.test', passwordHash: 'unused-test-hash', role: 'consumer', state: 'Oyo', city: 'Ibadan' });
    const base = await startApi(store);
    const firstToken = signSession(first); const secondToken = signSession(second);
    const firstKey = Keypair.random(); const secondKey = Keypair.random(); const replacementKey = Keypair.random();

    const connect = async (token: string, key: Keypair) => {
      const challenge = await post<{ unsignedXdr: string }>(base, '/wallets/challenge', { publicKey: key.publicKey(), network: 'testnet', adapter: 'VARIAL' }, token);
      expect(challenge.response.status).toBe(200);
      const envelope = TransactionBuilder.fromXDR(challenge.data.unsignedXdr, Networks.TESTNET);
      if (!('sign' in envelope)) throw new Error('Expected classic transaction envelope');
      envelope.sign(key);
      return post<{ wallet: { id: string; publicKey: string; connected: boolean; network: string } }>(base, '/wallets/verify', { publicKey: key.publicKey(), signedXdr: envelope.toXDR() }, token);
    };

    const firstConnected = await connect(firstToken, firstKey);
    expect(firstConnected.response.status).toBe(200);
    expect(firstConnected.data.wallet).toMatchObject({ publicKey: firstKey.publicKey(), connected: true, network: 'testnet' });
    const secondConnected = await connect(secondToken, secondKey);
    expect(secondConnected.response.status).toBe(200);

    const switched = await connect(firstToken, replacementKey);
    expect(switched.response.status).toBe(200);
    const firstList = await fetch(`${base}/wallets`, { headers: { authorization: `Bearer ${firstToken}` } }).then((r) => r.json()) as { wallets: { id: string; publicKey: string; connected: boolean }[] };
    expect(firstList.wallets).toHaveLength(2);
    expect(firstList.wallets.find((item) => item.publicKey === firstKey.publicKey())?.connected).toBe(false);
    expect(firstList.wallets.find((item) => item.publicKey === replacementKey.publicKey())?.connected).toBe(true);

    const deleted = await fetch(`${base}/wallets/${switched.data.wallet.id}`, { method: 'DELETE', headers: { authorization: `Bearer ${firstToken}` } });
    expect(deleted.status).toBe(200);
    const secondList = await fetch(`${base}/wallets`, { headers: { authorization: `Bearer ${secondToken}` } }).then((r) => r.json()) as { wallets: { publicKey: string; connected: boolean }[] };
    expect(secondList.wallets).toEqual([expect.objectContaining({ publicKey: secondKey.publicKey(), connected: true })]);

    const challenge = await post<{ unsignedXdr: string }>(base, '/wallets/challenge', { publicKey: replacementKey.publicKey(), network: 'testnet', adapter: 'VARIAL' }, firstToken);
    const forged = TransactionBuilder.fromXDR(challenge.data.unsignedXdr, Networks.TESTNET);
    if (!('sign' in forged)) throw new Error('Expected classic transaction envelope');
    forged.sign(secondKey);
    const rejected = await post<{ error: string }>(base, '/wallets/verify', { publicKey: replacementKey.publicKey(), signedXdr: forged.toXDR() }, firstToken);
    expect(rejected.response.status).toBe(403);
    expect(rejected.data.error).toContain('does not prove control');
  });

  it('rejects invalid network claims and prevents cross-consumer disconnects', async () => {
    const store = new DemoStore();
    const one = await store.createUser({ name: 'Consumer One', email: 'one@example.test', passwordHash: '', role: 'consumer', state: 'Lagos', city: 'Lagos' });
    const two = await store.createUser({ name: 'Consumer Two', email: 'two@example.test', passwordHash: '', role: 'consumer', state: 'Oyo', city: 'Ibadan' });
    const base = await startApi(store); const key = Keypair.random();
    const challenge = await post<{ unsignedXdr: string }>(base, '/wallets/challenge', { publicKey: key.publicKey(), network: 'testnet', adapter: 'VARIAL' }, signSession(one));
    const tx = TransactionBuilder.fromXDR(challenge.data.unsignedXdr, Networks.TESTNET);
    if (!('sign' in tx)) throw new Error('Expected classic transaction envelope');
    tx.sign(key);
    const connected = await post<{ wallet: { id: string } }>(base, '/wallets/verify', { publicKey: key.publicKey(), signedXdr: tx.toXDR() }, signSession(one));
    const unauthorized = await fetch(`${base}/wallets/${connected.data.wallet.id}`, { method: 'DELETE', headers: { authorization: `Bearer ${signSession(two)}` } });
    expect(unauthorized.status).toBe(404);
    const wrongNetwork = await post<{ error: string }>(base, '/wallets/challenge', { publicKey: key.publicKey(), network: 'public', adapter: 'VARIAL' }, signSession(one));
    expect(wrongNetwork.response.status).toBe(400);
  });
});

describe('initial administrator setup', () => {
  it('creates only the server-configured first admin, then rejects repeats and public admin signup', async () => {
    const setupToken = randomBytes(48).toString('base64url');
    const password = randomBytes(24).toString('base64url');
    process.env.ADMIN_SETUP_TOKEN = setupToken;
    process.env.ADMIN_SETUP_EMAIL = 'first-admin@example.com';
    let admin: any = null;
    const db: any = {
      $queryRaw: async () => [{}],
      $transaction: (callback: (tx: any) => Promise<unknown>) => callback(db),
      user: {
        findFirst: async () => admin ? { id: admin.id } : null,
        create: async ({ data }: any) => { admin = { id: 'initial-admin', ...data, role: 'ADMIN', createdAt: new Date() }; return admin; },
      },
      auditLog: { create: async () => ({}) },
    };
    const base = await startApi(new PrismaStore(db));
    const setup = await post<{ user: { email: string; role: string; passwordHash?: string }; token?: string }>(base, '/auth/admin/setup', { name: 'First Administrator', password, setupToken });
    expect(setup.response.status).toBe(201);
    expect(setup.data.user).toMatchObject({ email: 'first-admin@example.com', role: 'admin' });
    expect(setup.data.user.passwordHash).toBeUndefined();
    expect(setup.data.token).toBeUndefined();

    const repeated = await post<{ error: string }>(base, '/auth/admin/setup', { name: 'Another Admin', password, setupToken });
    expect(repeated.response.status).toBe(409);
    const publicAdminSignup = await post<{ error: string }>(base, '/auth/register', { name: 'Public Admin', email: 'public-admin@example.com', password, role: 'admin' });
    expect(publicAdminSignup.response.status).toBe(400);
  });
});

describe('shared provider-owner initial setup', () => {
  it('provisions one login via an out-of-band token and authenticates it against all six listings', async () => {
    const setupToken = randomBytes(48).toString('base64url');
    const password = randomBytes(24).toString('base64url');
    process.env.PROVIDER_OWNER_SETUP_TOKEN = setupToken;
    const ids = ['provider-darway-coast-nigeria', 'provider-gve-projects', 'provider-husk-power-nigeria', 'provider-powergen-renewable-energy-nigeria', 'provider-prado-power', 'provider-privida-power'];
    const account: any = { id: 'powercircle-shared-provider', ownerEmail: 'nwakoruche192@gmail.com', ownerUserId: null, profiles: ids.map((id) => ({ id })) };
    const providerRows = ids.map((id, index) => ({ id, userId: null, providerAccountId: account.id, providerAccount: account, name: `Supported listing ${index + 1}`, description: 'Publicly documented provider listing.', category: 'MINI_GRID', verification: 'PENDING_VERIFICATION', regulatoryNote: 'Not onboarded or verified by PowerCircle.', residential: true, commercial: true, available: false, stellarPublicKey: null, stellarNetwork: 'testnet', stellarWalletVerified: false, serviceAreas: [], evidence: [], services: [], reviews: [], createdAt: new Date(), updatedAt: new Date() }));
    let user: any = null;
    let sequence = 0;
    const db: any = {
      $transaction: (callback: (tx: any) => Promise<unknown>) => callback(db),
      providerAccount: {
        findUnique: async () => account,
        updateMany: async ({ where, data }: any) => { if (account.ownerUserId !== where.ownerUserId) return { count: 0 }; account.ownerUserId = data.ownerUserId; return { count: 1 }; },
      },
      user: {
        findUnique: async ({ where }: any) => user && (where.email ? user.email === where.email : user.id === where.id) ? { ...user, providerProfile: null, providerAccount: null } : null,
        create: async ({ data }: any) => { sequence++; user = { id: `owner-${sequence}`, ...data, role: 'PROVIDER', createdAt: new Date() }; return user; },
      },
      providerProfile: {
        findMany: async () => providerRows,
        findFirst: async ({ where }: any) => providerRows.find((row) => row.id === where.id && where.OR?.some((condition: any) => condition.providerAccount?.ownerUserId === account.ownerUserId)) ?? null,
      },
      connectionRequest: { findMany: async () => [] },
      subscription: { findMany: async () => [] },
      payment: { findMany: async () => [] },
      auditLog: { create: async () => ({}) },
    };
    const store = new PrismaStore(db);
    const base = await startApi(store);
    const setup = await post<{ user: { email: string; providerIds?: string[]; passwordHash?: string }; token: string }>(base, '/auth/provider-owner/setup', { name: 'PowerCircle Provider Owner', password, setupToken });
    expect(setup.response.status).toBe(201);
    expect(setup.data.user.email).toBe('nwakoruche192@gmail.com');
    expect(setup.data.user.providerIds).toBeUndefined();
    expect(setup.data.user.passwordHash).toBeUndefined();
    expect(sequence).toBe(1);
    expect(account.ownerUserId).toBe(user.id);

    const login = await post<{ user: { id: string; email: string; providerIds?: string[] } }>(base, '/auth/login', { email: 'nwakoruche192@gmail.com', password });
    expect(login.response.status).toBe(200);
    expect(login.data.user.providerIds).toBeUndefined();
    const ownedListings = await store.listProviderListings(login.data.user.id);
    expect(ownedListings.map((item) => item.id)).toEqual(ids);
    for (const id of ids) {
      const response = await fetch(`${base}/provider/me`, { headers: { authorization: `Bearer ${login.data.token}`, 'x-provider-listing': id } });
      expect(response.status).toBe(200);
      expect((await response.json()).provider.id).toBe(id);
    }
    const foreignListing = await fetch(`${base}/provider/me`, { headers: { authorization: `Bearer ${login.data.token}`, 'x-provider-listing': 'provider-not-owned' } });
    expect(foreignListing.status).toBe(404);
    const selectedDashboard = await fetch(`${base}/dashboard`, { headers: { authorization: `Bearer ${login.data.token}`, 'x-provider-listing': ids[4] } });
    expect(selectedDashboard.status).toBe(200);
    expect((await selectedDashboard.json()).provider.id).toBe(ids[4]);
    expect((await store.getProviderByUser(login.data.user.id, ids[5]))?.sharedAccount).toBe(true);
    const secondSetup = await post<{ error: string }>(base, '/auth/provider-owner/setup', { name: 'Second owner', password, setupToken });
    expect(secondSetup.response.status).toBe(409);
  });
});
