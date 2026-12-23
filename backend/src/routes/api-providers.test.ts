import express, { type NextFunction, type Request, type Response } from 'express';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Keypair } from '@stellar/stellar-sdk';
import { DemoStore } from '../lib/demo-store';
import { DomainError } from '../lib/errors';
import { PrismaStore } from '../lib/prisma-store';
import type { Store } from '../types';
import { signSession } from '../middleware/auth';
import { createApiRouter } from './api';

const createdAt = new Date('2026-01-01T00:00:00.000Z');

function providerRecord(id: string, demo: boolean) {
  const userId = demo ? 'demo-user-greengrid' : 'user-real';
  const serviceId = demo ? 'demo-service-greengrid-home' : 'service-real';
  const planId = demo ? 'demo-plan-greengrid-monthly' : 'plan-real';
  const reviewId = demo ? 'demo-review-1' : 'review-real';
  return {
    id, userId,
    name: demo ? 'GreenGrid Demo' : 'Real Provider',
    description: demo ? 'Fictional demonstration provider.' : 'Registered provider.',
    category: 'SOLAR',
    verification: demo ? 'VERIFIED_PLATFORM' : 'PENDING_VERIFICATION',
    regulatoryNote: demo ? 'Fictional demo status; not regulatory licensing.' : 'Platform review only.',
    residential: true, commercial: true, available: true, stellarPublicKey: null,
    createdAt, updatedAt: createdAt,
    user: { id: userId, email: demo ? 'greengrid@demo.powercircle' : 'real@example.com' },
    serviceAreas: [{ id: `area-${id}`, providerId: id, state: demo ? 'Lagos' : 'Enugu', city: demo ? 'Ikeja' : 'Enugu' }],
    services: [{
      id: serviceId, providerId: id, name: 'Service', description: 'Service description', category: 'SOLAR',
      requirements: demo ? ['Demo requirement'] : ['Real requirement'],
      residential: true, commercial: true, available: true,
      plans: [{ id: planId, serviceId, name: 'Plan', priceNGN: 1000, unit: 'per month', billing: 'Monthly', description: 'Plan description' }],
    }],
    reviews: [{
      id: reviewId, providerId: id, author: demo ? 'Demo customer' : 'Real customer', rating: 5,
      comment: demo ? 'Fictional demo review' : 'Real consumer review', demo, createdAt,
    }],
  };
}

const demoRecord = providerRecord('demo-provider-greengrid', true);
const realRecord = providerRecord('provider-real', false);
const verificationRecords = [
  {
    id: 'demo-verification-demo-provider-greengrid', providerId: demoRecord.id,
    status: 'VERIFIED_PLATFORM', note: 'Fictional demo verification', documents: [{ type: 'demo' }],
    reviewer: null, createdAt,
  },
  {
    id: 'verification-real', providerId: realRecord.id, status: 'PENDING_VERIFICATION',
    note: 'Platform review', documents: [], reviewer: null, createdAt,
  },
];

function makeStore(records = [demoRecord, realRecord]) {
  const db = {
    providerProfile: {
      findMany: vi.fn().mockResolvedValue(records),
      findUnique: vi.fn(({ where }: { where: { id: string } }) => Promise.resolve(records.find((record) => record.id === where.id))),
    },
    customerReview: {
      findMany: vi.fn(({ where }: { where?: { providerId?: string } }) => Promise.resolve(
        records.flatMap((record) => record.reviews).filter((review) => !where?.providerId || review.providerId === where.providerId),
      )),
    },
    verificationRecord: { findMany: vi.fn().mockResolvedValue(verificationRecords) },
  };
  return new PrismaStore(db);
}

let server: Server | undefined;

function transactionalDb(db: any) {
  db.$transaction = vi.fn((callback: (tx: any) => unknown) => callback(db));
  return db;
}

async function startApi(store: Store): Promise<string> {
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
  return `http://127.0.0.1:${address.port}/api`;
}

afterEach(async () => {
  if (!server) return;
  await new Promise<void>((resolve, reject) => server!.close((error) => error ? reject(error) : resolve()));
  server = undefined;
});

describe('provider dashboard legacy-schema API integration', () => {
  it('serves listings, dashboard, profile, and verification for a directly owned provider when additive tables are absent', async () => {
    const schemaDrift = Object.assign(new Error('column ProviderProfile.providerAccountId does not exist'), { code: 'P2022' });
    const profile = {
      id: 'provider-new', userId: 'provider-user', name: 'New Provider', description: 'Provider listing.', category: 'SOLAR',
      verification: 'PENDING_VERIFICATION', regulatoryNote: 'Awaiting platform review.', residential: true, commercial: false,
      available: false, stellarPublicKey: null, createdAt, updatedAt: createdAt, serviceAreas: [], services: [], reviews: [],
    };
    const providerProfile = {
      findMany: vi.fn().mockRejectedValueOnce(schemaDrift).mockResolvedValue([profile]),
      findFirst: vi.fn().mockRejectedValueOnce(schemaDrift).mockResolvedValue(profile),
    };
    const store = new PrismaStore({ providerProfile, verificationRecord: { findMany: vi.fn().mockResolvedValue([]) } });
    const providerUser = {
      id: 'provider-user', name: 'Provider Owner', email: 'provider@example.test', role: 'provider' as const,
      providerId: 'provider-new', providerIds: ['provider-new'], createdAt: createdAt.toISOString(),
    };
    vi.spyOn(store, 'findUserById').mockResolvedValue(providerUser);
    vi.spyOn(store, 'listRequests').mockResolvedValue([]);
    vi.spyOn(store, 'listSubscriptions').mockResolvedValue([]);
    vi.spyOn(store, 'listPayments').mockResolvedValue([]);
    const base = await startApi(store);
    const headers = { authorization: `Bearer ${signSession(providerUser)}` };

    const listingsResponse = await fetch(`${base}/provider/listings`, { headers });
    expect(listingsResponse.status).toBe(200);
    expect((await listingsResponse.json()).providers.map((item: { id: string }) => item.id)).toEqual(['provider-new']);

    const dashboardResponse = await fetch(`${base}/dashboard`, { headers });
    expect(dashboardResponse.status).toBe(200);
    expect((await dashboardResponse.json()).provider.id).toBe('provider-new');

    const profileResponse = await fetch(`${base}/provider/me`, { headers });
    expect(profileResponse.status).toBe(200);
    expect((await profileResponse.json()).provider.id).toBe('provider-new');

    const verificationResponse = await fetch(`${base}/provider/me/verification`, { headers });
    expect(verificationResponse.status).toBe(200);
    expect((await verificationResponse.json()).records).toEqual([]);

    expect(providerProfile.findMany.mock.calls[1][0].where).toEqual({ userId: 'provider-user' });
    expect(providerProfile.findFirst.mock.calls[1][0].where).toEqual({ userId: 'provider-user' });
  });

  it('lets a provider save their own Testnet address using the legacy public-key column', async () => {
    const schemaDrift = Object.assign(new Error('column ProviderProfile.stellarNetwork does not exist'), { code: 'P2022' });
    const key = Keypair.random().publicKey();
    const profile = {
      id: 'provider-new', userId: 'provider-user', name: 'New Provider', description: 'Provider listing.', category: 'SOLAR',
      verification: 'PENDING_VERIFICATION', regulatoryNote: 'Awaiting platform review.', residential: true, commercial: false,
      available: false, stellarPublicKey: null, createdAt, updatedAt: createdAt, serviceAreas: [], services: [], reviews: [],
    };
    const providerProfile = {
      findFirst: vi.fn().mockRejectedValueOnce(schemaDrift).mockResolvedValue(profile),
      update: vi.fn().mockRejectedValue(schemaDrift),
      findUnique: vi.fn().mockRejectedValueOnce(schemaDrift).mockResolvedValue({ ...profile, stellarPublicKey: key }),
    };
    const executeRaw = vi.fn().mockResolvedValue(1);
    const store = new PrismaStore({ providerProfile, $executeRaw: executeRaw, auditLog: { create: vi.fn().mockResolvedValue({}) } });
    const providerUser = {
      id: 'provider-user', name: 'Provider Owner', email: 'provider@example.test', role: 'provider' as const,
      providerId: 'provider-new', providerIds: ['provider-new'], createdAt: createdAt.toISOString(),
    };
    vi.spyOn(store, 'findUserById').mockResolvedValue(providerUser);
    const base = await startApi(store);
    const response = await fetch(`${base}/provider/me/wallet`, {
      method: 'PATCH', headers: { authorization: `Bearer ${signSession(providerUser)}`, 'content-type': 'application/json', 'x-provider-listing': 'provider-new' },
      body: JSON.stringify({ stellarPublicKey: key, stellarNetwork: 'testnet' }),
    });

    expect(response.status).toBe(200);
    const result = (await response.json()).provider;
    expect(result).toMatchObject({ id: 'provider-new', stellarPublicKey: key, stellarNetwork: 'testnet', stellarWalletVerified: true });
    expect(providerProfile.findFirst.mock.calls[1][0].where).toEqual({ id: 'provider-new', userId: 'provider-user' });
    expect(providerProfile.update).toHaveBeenCalledOnce();
    expect(executeRaw).toHaveBeenCalledOnce();
    expect(executeRaw.mock.calls[0][0].join(' ')).toContain('UPDATE "ProviderProfile"');
    expect(executeRaw.mock.calls[0][1]).toContain(key);
  });

  it('updates a provider profile when production still has the original schema', async () => {
    const sharedAccountDrift = Object.assign(new Error('table ProviderAccount does not exist'), { code: 'P2021' });
    const additiveColumnDrift = Object.assign(new Error('column ProviderProfile.headquartersState does not exist'), { code: 'P2022' });
    const profile = {
      id: 'provider-new', userId: 'provider-user', name: 'Old Name', description: 'Original provider profile.', category: 'SOLAR',
      verification: 'PENDING_VERIFICATION', regulatoryNote: 'Awaiting platform review.', residential: true, commercial: false,
      available: false, stellarPublicKey: null, createdAt, updatedAt: createdAt, serviceAreas: [], services: [], reviews: [],
    };
    const updatedProfile = {
      ...profile, name: 'Updated Provider', description: 'Updated provider profile description.', contactPhone: '+2348012345678',
      residential: true, commercial: true, available: false,
      serviceAreas: [{ id: 'area-new', providerId: profile.id, state: 'Kaduna', city: 'Kaduna' }],
    };
    const providerProfile = {
      findFirst: vi.fn().mockRejectedValueOnce(sharedAccountDrift).mockResolvedValue(profile),
      update: vi.fn().mockRejectedValue(additiveColumnDrift),
      findUnique: vi.fn().mockRejectedValueOnce(additiveColumnDrift).mockResolvedValue(updatedProfile),
    };
    const providerServiceArea = {
      deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
      createMany: vi.fn().mockResolvedValue({ count: 1 }),
    };
    const executeRaw = vi.fn().mockResolvedValue(1);
    const transactionClient = { $executeRaw: executeRaw, providerServiceArea };
    const store = new PrismaStore({
      providerProfile, providerServiceArea,
      $transaction: vi.fn((operation: (tx: any) => unknown) => operation(transactionClient)),
    });
    const providerUser = {
      id: 'provider-user', name: 'Provider Owner', email: 'provider@example.test', role: 'provider' as const,
      providerId: profile.id, providerIds: [profile.id], createdAt: createdAt.toISOString(),
    };
    vi.spyOn(store, 'findUserById').mockResolvedValue(providerUser);
    const base = await startApi(store);
    const response = await fetch(`${base}/provider/me`, {
      method: 'PATCH', headers: { authorization: `Bearer ${signSession(providerUser)}`, 'content-type': 'application/json', 'x-provider-listing': profile.id },
      body: JSON.stringify({
        name: 'Updated Provider', description: 'Updated provider profile description.', category: 'Solar',
        contactPhone: '+2348012345678', regulatoryNote: 'Awaiting platform review.',
        residential: true, commercial: true, available: false,
        serviceAreas: [{ state: 'Kaduna', cities: ['Kaduna'] }],
      }),
    });

    expect(response.status).toBe(200);
    expect((await response.json()).provider).toMatchObject({
      id: profile.id, name: 'Updated Provider', contactPhone: '+2348012345678',
      serviceAreas: [{ state: 'Kaduna', cities: ['Kaduna'] }],
    });
    expect(providerProfile.findFirst.mock.calls[1][0]).toMatchObject({ where: { id: profile.id, userId: providerUser.id } });
    expect(providerProfile.update).not.toHaveBeenCalled();
    expect(executeRaw).toHaveBeenCalledOnce();
    expect(executeRaw.mock.calls[0][0].join(' ')).toContain('"contactPhone"');
    expect(executeRaw.mock.calls[0]).toContain('+2348012345678');
    expect(providerServiceArea.deleteMany).toHaveBeenCalledOnce();
    expect(providerServiceArea.createMany).toHaveBeenCalledOnce();
  });

  it('acknowledges a committed legacy wallet save even when audit logging and the rich profile reload fail', async () => {
    const key = Keypair.random().publicKey();
    const profile = {
      id: 'provider-new', userId: 'provider-user', name: 'New Provider', description: 'Provider listing.', category: 'SOLAR',
      verification: 'PENDING_VERIFICATION', regulatoryNote: 'Awaiting platform review.', residential: true, commercial: false,
      available: false, stellarPublicKey: null, createdAt, updatedAt: createdAt, serviceAreas: [], services: [], reviews: [],
    };
    const providerProfile = {
      findFirst: vi.fn().mockResolvedValue(profile),
      update: vi.fn().mockResolvedValue({ ...profile, stellarPublicKey: key }),
    };
    const store = new PrismaStore({
      providerProfile,
      auditLog: { create: vi.fn().mockRejectedValue(new Error('audit table unavailable')) },
    });
    const loggedError = vi.spyOn(console, 'error').mockImplementation(() => {});
    const providerUser = {
      id: 'provider-user', name: 'Provider Owner', email: 'provider@example.test', role: 'provider' as const,
      providerId: 'provider-new', providerIds: ['provider-new'], createdAt: createdAt.toISOString(),
    };
    vi.spyOn(store, 'findUserById').mockResolvedValue(providerUser);
    vi.spyOn(store, 'getProvider').mockRejectedValue(new Error('profile relation unavailable'));
    const base = await startApi(store);
    const response = await fetch(`${base}/provider/me/wallet`, {
      method: 'PATCH', headers: { authorization: `Bearer ${signSession(providerUser)}`, 'content-type': 'application/json', 'x-provider-listing': 'provider-new' },
      body: JSON.stringify({ stellarPublicKey: key, stellarNetwork: 'testnet' }),
    });

    expect(response.status).toBe(200);
    expect((await response.json()).provider).toMatchObject({
      id: 'provider-new', stellarPublicKey: key, stellarNetwork: 'testnet', stellarWalletVerified: true,
    });
    expect(providerProfile.update).toHaveBeenCalledOnce();
    expect(loggedError).toHaveBeenCalledTimes(2);
    loggedError.mockRestore();
  });
});

describe('PostgreSQL authentication routes', () => {
  it('does not require a bearer token for browser preflight requests to protected routes', async () => {
    const baseUrl = await startApi(new DemoStore());
    const response = await fetch(`${baseUrl}/provider/me/wallet`, {
      method: 'OPTIONS',
      headers: {
        origin: 'https://powercircle.vercel.app',
        'access-control-request-method': 'PATCH',
        'access-control-request-headers': 'authorization,content-type',
      },
    });
    expect(response.status).not.toBe(401);
  });

  it('registers and signs in consumers and providers with hashed passwords; restricts demo and admin registration', async () => {
    const records: any[] = [];
    let sequence = 0;
    const postgres = new PrismaStore(transactionalDb({
      user: {
        findUnique: vi.fn(({ where }: { where: { email?: string; id?: string } }) => Promise.resolve(
          records.find((record) => where.email ? record.email === where.email : record.id === where.id) ?? null,
        )),

        create: vi.fn(({ data }: { data: any }) => {
          sequence += 1;
          const id = `postgres-user-${sequence}`;
          const record = {
            id, name: data.name, email: data.email, passwordHash: data.passwordHash, role: data.role,
            createdAt: new Date().toISOString(),
            consumerProfile: data.consumerProfile ? { id: `consumer-${sequence}`, userId: id, ...data.consumerProfile.create } : null,
            providerProfile: data.providerProfile ? { id: `provider-${sequence}`, userId: id } : null,
          };
          records.push(record);
          return Promise.resolve(record);
        }),
      },
      providerProfile: { findUnique: vi.fn(({ where }: { where: { userId?: string } }) => Promise.resolve(
        records.find((record) => record.id === where.userId)?.providerProfile ?? null,
      )) },
      verificationRecord: { create: vi.fn().mockResolvedValue({}) },
      auditLog: { create: vi.fn().mockResolvedValue({}) },
    }));
    const baseUrl = await startApi(postgres);
    const originalCorsOrigin = process.env.CORS_ORIGIN;
    process.env.CORS_ORIGIN = 'https://powercircle.example,https://preview.powercircle.example';
    const signupPage = await fetch(`${baseUrl}/auth/register`, { redirect: 'manual' });
    if (originalCorsOrigin === undefined) delete process.env.CORS_ORIGIN;
    else process.env.CORS_ORIGIN = originalCorsOrigin;
    expect(signupPage.status).toBe(302);
    expect(signupPage.headers.get('location')).toBe('https://powercircle.example/register');
    const consumerResponse = await fetch(`${baseUrl}/auth/register`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'DB Consumer', email: 'consumer@postgres.example', password: 'secure consumer password', role: 'consumer', state: 'Lagos', city: 'Ikeja' }),
    });
    expect(consumerResponse.status).toBe(201);
    expect(records[0].passwordHash).toMatch(/^scrypt:/);
    const consumerLogin = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'consumer@postgres.example', password: 'secure consumer password' }),
    });
    expect(consumerLogin.status).toBe(200);
    const consumerSession = await consumerLogin.json();
    expect(consumerSession.user.role).toBe('consumer');
    expect(typeof consumerSession.token).toBe('string');

    const me = await fetch(`${baseUrl}/auth/me`, { headers: { authorization: `Bearer ${consumerSession.token}` } });
    expect(me.status).toBe(200);
    expect((await me.json()).user.email).toBe('consumer@postgres.example');
    expect((await fetch(`${baseUrl}/auth/me`)).status).toBe(401);

    const wrongPassword = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'consumer@postgres.example', password: 'incorrect password' }),
    });
    expect(wrongPassword.status).toBe(401);
    const unknownEmail = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'missing@postgres.example', password: 'irrelevant password' }),
    });
    expect(unknownEmail.status).toBe(401);
    const duplicate = await fetch(`${baseUrl}/auth/register`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Existing Consumer', email: 'CONSUMER@POSTGRES.EXAMPLE', password: 'another secure password', role: 'consumer', state: 'Lagos', city: 'Ikeja' }),
    });
    expect(duplicate.status).toBe(409);

    const providerResponse = await fetch(`${baseUrl}/auth/register`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        name: 'DB Provider', email: 'provider@postgres.example', password: 'secure provider password', role: 'provider',
        provider: { name: 'DB Provider', description: 'A provider profile for Postgres auth regression.', category: 'Solar',
          serviceAreas: [{ state: 'Lagos', cities: ['Ikeja'] }], residential: true, commercial: false,
          available: true, regulatoryNote: 'Awaiting platform review.' },
      }),
    });
    expect(providerResponse.status).toBe(201);
    expect(records[1].passwordHash).toMatch(/^scrypt:/);
    const providerLogin = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'provider@postgres.example', password: 'secure provider password' }),
    });
    expect(providerLogin.status).toBe(200);
    expect((await providerLogin.json()).user.role).toBe('provider');

    const demo = await fetch(`${baseUrl}/auth/demo/consumer`, { method: 'POST' });
    expect(demo.status).toBe(404);
    const admin = await fetch(`${baseUrl}/auth/register`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Admin', email: 'admin@postgres.example', password: 'secure admin password', role: 'admin' }),
    });
    expect(admin.status).toBe(400);
  });
  it('propagates PostgreSQL failures as sanitized server errors for login and /auth/me', async () => {
    const failingStore = new PrismaStore({
      user: { findUnique: vi.fn().mockRejectedValue(new Error('sensitive database diagnostic')) },
    });
    const baseUrl = await startApi(failingStore);
    const login = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'account@example.test', password: 'some password' }),
    });
    expect(login.status).toBe(500);
    const loginError = await login.json();
    expect(JSON.stringify(loginError)).not.toContain('sensitive database diagnostic');

    const token = signSession({ id: 'existing-user', name: 'Existing User', email: 'account@example.test', role: 'consumer', createdAt: new Date().toISOString() });
    const me = await fetch(`${baseUrl}/auth/me`, { headers: { authorization: `Bearer ${token}` } });
    expect(me.status).toBe(500);
    const meError = await me.json();
    expect(JSON.stringify(meError)).not.toContain('sensitive database diagnostic');
  });
});

describe('PostgreSQL demo provider propagation', () => {
  it('discards forged receiving keys from provider registration and ordinary profile updates', async () => {
    const store = new DemoStore();
    const baseUrl = await startApi(store);
    const forgedRegistrationKey = Keypair.random().publicKey();
    const register = await fetch(`${baseUrl}/auth/register`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        name: 'New Provider', email: 'forged-wallet@example.com', password: 'correct horse battery', role: 'provider',
        provider: {
          name: 'New Provider', description: 'A newly registered provider profile.', category: 'Solar',
          serviceAreas: [{ state: 'Lagos', cities: ['Ikeja'] }], residential: true, commercial: false,
          available: true, regulatoryNote: 'Awaiting platform document review.', stellarPublicKey: forgedRegistrationKey,
        },
      }),
    });
    expect(register.status).toBe(201);
    const registration = await register.json();
    const created = await store.getProviderByUser(registration.user.id);
    expect(created?.stellarPublicKey).toBeUndefined();
    expect(created?.stellarWalletVerified).toBeFalsy();

    const forgedProfileKey = Keypair.random().publicKey();
    const profileUpdate = await fetch(`${baseUrl}/provider/me`, {
      method: 'PATCH', headers: { 'content-type': 'application/json', authorization: `Bearer ${registration.token}` },
      body: JSON.stringify({
        name: 'New Provider Updated', description: 'Updated provider profile description.', category: 'Solar',
        serviceAreas: [{ state: 'Lagos', cities: ['Ikeja'] }], residential: true, commercial: false,
        available: true, regulatoryNote: 'Awaiting platform document review.', stellarPublicKey: forgedProfileKey,
      }),
    });
    expect(profileUpdate.status).toBe(200);
    const afterProfileUpdate = await store.getProviderByUser(registration.user.id);
    expect(afterProfileUpdate?.stellarPublicKey).toBeUndefined();
    expect(afterProfileUpdate?.stellarWalletVerified).toBeFalsy();
  });
  it('carries demo provider, review, and verification flags through the API without losing relationships', async () => {
    const store = makeStore();
    const baseUrl = await startApi(store);
    const response = await fetch(`${baseUrl}/providers`);
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.demo).toBe(true);
    const demo = body.providers.find((provider: { id: string }) => provider.id === demoRecord.id);
    const real = body.providers.find((provider: { id: string }) => provider.id === realRecord.id);
    expect(demo.demo).toBe(true);
    expect(demo.plans).toHaveLength(1);
    expect(demo.serviceAreas).toHaveLength(1);
    expect(real.demo).toBe(false);

    const details = await (await fetch(`${baseUrl}/providers/${demoRecord.id}`)).json();
    expect(details.demo).toBe(true);
    expect(details.provider.demo).toBe(true);
    expect(details.reviews).toHaveLength(1);
    expect(details.reviews[0].demo).toBe(true);

    const records = await store.listVerificationRecords();
    expect(records.find((record) => record.providerId === demoRecord.id)?.demo).toBe(true);
    expect(records.find((record) => record.providerId === realRecord.id)?.demo).toBe(false);
    const stats = await (await fetch(`${baseUrl}/marketplace/stats`)).json();
    expect(stats.demo).toBe(true);
  });

  it('keeps a real provider non-demo even when its retained legacy user ID looks like demo data', async () => {
    const legacyUserRecord = {
      ...realRecord,
      id: 'provider-darway-coast-nigeria', userId: 'demo-user-greengrid', available: false,
      verification: 'PENDING_VERIFICATION',
      name: 'Darway Coast Nigeria Limited', description: 'Public project information.',
      regulatoryNote: 'Not onboarded or verified by PowerCircle.',
      serviceAreas: [], services: [], reviews: [],
      user: { id: 'demo-user-greengrid', email: 'greengrid@demo.powercircle' },
    };
    const store = makeStore([legacyUserRecord]);
    const baseUrl = await startApi(store);
    const body = await (await fetch(`${baseUrl}/providers`)).json();
    expect(body.demo).toBe(false);
    expect(body.providers[0].id).toBe('provider-darway-coast-nigeria');
    expect(body.providers[0].demo).toBe(false);
    expect(body.providers[0].available).toBe(false);
    expect(body.providers[0].verification).toBe('Pending verification');
  });

  it('exposes evidence filters without turning evidence into declared request coverage', async () => {
    const evidenceRecord = {
      ...realRecord,
      id: 'provider-real-evidence', available: false, verification: 'PENDING_VERIFICATION',
      serviceAreas: [{ id: 'area-declared', providerId: 'provider-real-evidence', state: 'Nasarawa', city: 'Declared city' }],
      evidence: [{
        id: 'evidence-planned', providerId: 'provider-real-evidence', state: 'Nasarawa', community: 'Planned community', lga: 'Doma',
        projectName: 'Proposed mini-grid', projectStatus: 'PLANNED', locationPrecision: 'COMMUNITY',
        sourceUrl: 'https://example.com/planned', evidenceDate: createdAt, checkedAt: createdAt, createdAt, updatedAt: createdAt,
      }],
    };
    const store = makeStore([evidenceRecord]);
    const baseUrl = await startApi(store);
    const planned = await (await fetch(`${baseUrl}/providers?evidenceState=Nasarawa&lga=Doma&community=Planned&projectStatus=planned`)).json();
    expect(planned.providers).toHaveLength(1);
    expect(planned.providers[0].evidence[0]).toEqual(expect.objectContaining({
      community: 'Planned community', lga: 'Doma', projectStatus: 'planned', projectName: 'Proposed mini-grid',
    }));
    expect(planned.providers[0].paymentEligible).toBe(false);
    const requestAndEvidence = await (await fetch(`${baseUrl}/providers?state=Nasarawa&city=Kiguna&lga=Doma`)).json();
    expect(requestAndEvidence.providers).toHaveLength(0);
    const operational = await (await fetch(`${baseUrl}/providers?projectStatus=operational`)).json();
    expect(operational.providers).toHaveLength(0);
  });

  it('keeps regular PostgreSQL providers and reviews non-demo and preserves their relationships', async () => {
    const store = makeStore();
    const baseUrl = await startApi(store);
    const body = await (await fetch(`${baseUrl}/providers?state=Enugu&city=Enugu`)).json();
    expect(body.demo).toBe(false);
    expect(body.providers).toHaveLength(1);
    expect(body.providers[0].id).toBe(realRecord.id);
    expect(body.providers[0].demo).toBe(false);
    expect(body.providers[0].plans).toHaveLength(1);
    expect(body.providers[0].serviceAreas).toHaveLength(1);

    const details = await (await fetch(`${baseUrl}/providers/${realRecord.id}`)).json();
    expect(details.demo).toBe(false);
    expect(details.reviews[0].demo).toBe(false);
  });
});
