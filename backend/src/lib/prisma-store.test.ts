import { describe, expect, it, vi } from 'vitest';
import { Keypair } from '@stellar/stellar-sdk';
import { PrismaStore } from './prisma-store';
import type { ProviderInput } from '../types';

const createdAt = new Date('2026-12-21T00:00:00.000Z');

function transactionalDb<T extends Record<string, any>>(db: T) {
  return Object.assign(db, { $transaction: vi.fn((callback: (tx: T) => unknown) => callback(db)) });
}

describe('PrismaStore authentication schema compatibility', () => {
  it('stores provider-submitted verification documents as pending and resets a prior status', async () => {
    const document = {
      id: 'd0c8a35d-d307-412a-a01e-9a36e6d97651', name: 'CAC certificate.pdf', category: 'CAC registration' as const,
      contentType: 'application/pdf' as const, size: 100, storagePath: 'provider-1/d0c8a35d-d307-412a-a01e-9a36e6d97651.pdf', uploadedAt: createdAt.toISOString(),
    };
    const update = vi.fn().mockResolvedValue({});
    const create = vi.fn().mockResolvedValue({ id: 'verification-submission-1', providerId: 'provider-1', status: 'PENDING_VERIFICATION', note: 'Provider documents submitted; awaiting platform review.', documents: [document], reviewerId: null, createdAt });
    const db: Record<string, any> = {
      providerProfile: { findUnique: vi.fn().mockResolvedValue({ id: 'provider-1', verification: 'VERIFIED_PLATFORM' }), update },
      verificationRecord: { create },
    };
    db.$transaction = vi.fn((operations: Promise<unknown>[]) => Promise.all(operations));
    const store = new PrismaStore(db);

    const record = await store.submitProviderVerification({ providerId: 'provider-1', documents: [document] });

    expect(update).toHaveBeenCalledWith({ where: { id: 'provider-1' }, data: { verification: 'PENDING_VERIFICATION' } });
    expect(create).toHaveBeenCalledWith({ data: expect.objectContaining({ providerId: 'provider-1', status: 'PENDING_VERIFICATION', reviewerId: null, documents: [document] }) });
    expect(record).toMatchObject({ id: 'verification-submission-1', status: 'Pending verification', documents: [document], demo: false });
  });

  it('returns a consumer registration from stable columns without a broad post-create provider include', async () => {
    const findUnique = vi.fn()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({
        id: 'consumer-1', name: 'Consumer', email: 'consumer@example.com', role: 'CONSUMER', createdAt,
        consumerProfile: { state: 'Lagos', city: 'Ikeja' }, providerProfile: null,
      });
    const store = new PrismaStore(transactionalDb({
      user: { findUnique, create: vi.fn().mockResolvedValue({ id: 'consumer-1', email: 'consumer@example.com' }) },
      auditLog: { create: vi.fn().mockResolvedValue({}) },
    }));
    const created = await store.createUser({
      name: 'Consumer', email: 'consumer@example.com', passwordHash: 'scrypt:test', role: 'consumer', state: 'Lagos', city: 'Ikeja',
    });
    expect(created).toMatchObject({ id: 'consumer-1', email: 'consumer@example.com', state: 'Lagos', city: 'Ikeja' });
    expect(findUnique.mock.calls[1][0].select.providerProfile).toEqual({ select: { id: true } });
    expect(findUnique.mock.calls[1][0].select.providerAccount).toBeUndefined();
    expect(findUnique.mock.calls[1][0].include).toBeUndefined();
  });

  it('selects only stable identity and profile fields rather than all migrated provider columns', async () => {
    const findUnique = vi.fn().mockResolvedValue({
      id: 'consumer-1', name: 'Consumer', email: 'consumer@example.com', passwordHash: 'scrypt:hash',
      role: 'CONSUMER', createdAt, consumerProfile: { state: 'Lagos', city: 'Ikeja' }, providerProfile: null,
    });
    const store = new PrismaStore({ user: { findUnique } });
    const auth = await store.findUserByEmail(' CONSUMER@EXAMPLE.COM ');
    expect(auth?.email).toBe('consumer@example.com');
    expect(auth?.role).toBe('consumer');
    const emailQuery = findUnique.mock.calls[0][0];
    expect(emailQuery.where.email).toBe('consumer@example.com');
    expect(emailQuery.select.providerProfile).toEqual({ select: { id: true } });
    expect(emailQuery.select.consumerProfile).toEqual({ select: { state: true, city: true } });
    expect(emailQuery.select.providerAccount).toBeUndefined();
    expect(emailQuery.include).toBeUndefined();

    await store.findUserById('consumer-1');
    const idQuery = findUnique.mock.calls[1][0];
    expect(idQuery.select.passwordHash).toBeUndefined();
    expect(idQuery.select.providerProfile).toEqual({ select: { id: true } });
  });

  it('creates a provider account through baseline SQL if Prisma hits an unapplied additive migration', async () => {
    const missingColumn = Object.assign(new Error('The column ProviderProfile.providerAccountId does not exist'), { code: 'P2022' });
    const executeRaw = vi.fn().mockResolvedValue(1);
    const userFindUnique = vi.fn().mockResolvedValue(null);
    const db: Record<string, any> = {
      user: { findUnique: userFindUnique, create: vi.fn() },
      $executeRaw: executeRaw,
    };
    db.$transaction = vi.fn()
      .mockRejectedValueOnce(missingColumn)
      .mockImplementationOnce((callback: (tx: typeof db) => unknown) => callback(db));
    const store = new PrismaStore(db);
    const provider: ProviderInput = {
      name: 'New Provider Ltd', description: 'Provider signup compatibility test.', category: 'Solar',
      serviceAreas: [{ state: 'Lagos', cities: ['Ikeja'] }], residential: true, commercial: false,
      available: true, regulatoryNote: 'Pending platform review; no licence is claimed.',
    };

    const created = await store.createUser({
      name: 'Provider Owner', email: 'provider@example.test', passwordHash: 'scrypt:hashed', role: 'provider', provider,
    });

    expect(created).toMatchObject({ email: 'provider@example.test', role: 'provider', providerIds: [created.providerId] });
    expect(executeRaw).toHaveBeenCalledTimes(5);
    expect(executeRaw.mock.calls.map(([template]) => String(template.join('')))).toEqual(expect.arrayContaining([
      expect.stringContaining('INSERT INTO "User"'),
      expect.stringContaining('INSERT INTO "ProviderProfile"'),
      expect.stringContaining('INSERT INTO "ProviderServiceArea"'),
      expect.stringContaining('INSERT INTO "VerificationRecord"'),
      expect.stringContaining('INSERT INTO "AuditLog"'),
    ]));
    expect(db.$transaction).toHaveBeenCalledTimes(2);
  });
});

describe('PrismaStore shared provider-account queries', () => {
  it('scopes provider request, subscription, and payment lists by shared account without loading it in auth', async () => {
    const findMany = vi.fn().mockResolvedValue([]);
    const store = new PrismaStore({
      connectionRequest: { findMany }, subscription: { findMany }, payment: { findMany },
    });
    const owner = { id: 'owner-user', name: 'Owner', email: 'owner@example.test', role: 'provider' as const, createdAt: createdAt.toISOString() };

    await store.listRequests(owner);
    expect(findMany.mock.calls[0][0].where).toEqual({ provider: { providerAccount: { ownerUserId: owner.id } } });
    await store.listSubscriptions(owner);
    expect(findMany.mock.calls[1][0].where).toEqual({ provider: { providerAccount: { ownerUserId: owner.id } } });
    await store.listPayments(owner);
    expect(findMany.mock.calls[2][0].where).toEqual({ provider: { providerAccount: { ownerUserId: owner.id } } });
  });

  it('keeps consumer dashboard reads on the original provider schema', async () => {
    const requestFindMany = vi.fn().mockResolvedValue([]);
    const subscriptionFindMany = vi.fn().mockResolvedValue([]);
    const paymentFindMany = vi.fn().mockResolvedValue([]);
    const store = new PrismaStore({
      connectionRequest: { findMany: requestFindMany }, subscription: { findMany: subscriptionFindMany }, payment: { findMany: paymentFindMany },
    });
    const consumer = { id: 'consumer-1', name: 'Consumer', email: 'consumer@example.test', role: 'consumer' as const, createdAt: createdAt.toISOString() };

    await store.listRequests(consumer);
    const requestProvider = requestFindMany.mock.calls[0][0].include.provider;
    expect(requestProvider.select).toMatchObject({ id: true, name: true, available: true, verification: true, stellarPublicKey: true });
    expect(requestProvider.select.providerAccountId).toBeUndefined();
    expect(requestProvider.select.testnetDemo).toBeUndefined();

    await store.listSubscriptions(consumer);
    expect(subscriptionFindMany.mock.calls[0][0].include.provider).toBeUndefined();

    await store.listPayments(consumer);
    const paymentProvider = paymentFindMany.mock.calls[0][0].include.provider;
    expect(paymentProvider.select.serviceAreas).toBe(true);
    expect(paymentProvider.select.providerAccountId).toBeUndefined();
    expect(paymentProvider.select.testnetDemo).toBeUndefined();
  });

  it('falls back to baseline provider fields when additive evidence/account schema is missing', async () => {
    const schemaDrift = Object.assign(new Error('relation "ProviderProjectEvidence" does not exist'), { code: 'P2021' });
    const findMany = vi.fn()
      .mockRejectedValueOnce(schemaDrift)
      .mockResolvedValueOnce([{
        id: 'provider-1', userId: 'provider-user', name: 'Provider', description: 'A listed provider.', category: 'SOLAR',
        verification: 'PENDING_VERIFICATION', regulatoryNote: 'Pending review.', residential: true, commercial: false,
        available: false, stellarPublicKey: null, createdAt, updatedAt: createdAt, serviceAreas: [], services: [], reviews: [],
      }]);
    const store = new PrismaStore({ providerProfile: { findMany } });

    const providers = await store.listProviders();

    expect(findMany).toHaveBeenCalledTimes(2);
    expect(findMany.mock.calls[0][0].include.providerAccount).toBeDefined();
    expect(findMany.mock.calls[1][0].select.evidence).toBeUndefined();
    expect(findMany.mock.calls[1][0].select.providerAccount).toBeUndefined();
    expect(providers).toMatchObject([{ id: 'provider-1', name: 'Provider', evidence: [], serviceAreas: [] }]);
  });

  it('loads directly owned provider dashboards and verification without additive shared-account schema', async () => {
    const schemaDrift = Object.assign(new Error('column ProviderProfile.providerAccountId does not exist'), { code: 'P2022' });
    const providerRecord = {
      id: 'provider-new', userId: 'provider-user', name: 'New Provider', description: 'Provider listing.', category: 'SOLAR',
      verification: 'PENDING_VERIFICATION', regulatoryNote: 'Pending review.', residential: true, commercial: false,
      available: false, stellarPublicKey: null, createdAt, updatedAt: createdAt, serviceAreas: [], services: [], reviews: [],
    };
    const findMany = vi.fn().mockRejectedValueOnce(schemaDrift).mockResolvedValueOnce([providerRecord]);
    const findFirst = vi.fn().mockRejectedValueOnce(schemaDrift).mockResolvedValueOnce(providerRecord);
    const store = new PrismaStore({ providerProfile: { findMany, findFirst } });

    const listings = await store.listProviderListings('provider-user');
    const provider = await store.getProviderByUser('provider-user', 'provider-new');

    expect(findMany.mock.calls[1][0]).toMatchObject({ where: { userId: 'provider-user' } });
    expect(findMany.mock.calls[1][0].select.providerAccount).toBeUndefined();
    expect(findFirst.mock.calls[1][0]).toMatchObject({ where: { id: 'provider-new', userId: 'provider-user' } });
    expect(findFirst.mock.calls[1][0].select.evidence).toBeUndefined();
    expect(listings).toMatchObject([{ id: 'provider-new', userId: 'provider-user', evidence: [] }]);
    expect(provider).toMatchObject({ id: 'provider-new', userId: 'provider-user', evidence: [] });
  });
});

describe('PrismaStore request conversations', () => {
  it('limits conversation reads and sends to the request consumer or provider', async () => {
    const requestFindUnique = vi.fn().mockResolvedValue({
      id: 'request-1', status: 'PENDING', providerId: 'provider-1',
      consumer: { userId: 'consumer-1' }, provider: { userId: 'provider-1-user' },
    });
    const messageFindMany = vi.fn().mockResolvedValue([{ id: 'message-1', requestId: 'request-1', senderUserId: 'consumer-1', body: 'Hello', createdAt, sender: { name: 'Consumer' } }]);
    const messageCreate = vi.fn().mockResolvedValue({ id: 'message-2', requestId: 'request-1', senderUserId: 'provider-1-user', body: 'Reply', createdAt, sender: { name: 'Provider' } });
    const store = new PrismaStore({ connectionRequest: { findUnique: requestFindUnique }, connectionMessage: { findMany: messageFindMany, create: messageCreate } });
    const consumer = { id: 'consumer-1', name: 'Consumer', email: 'consumer@example.test', role: 'consumer' as const, createdAt: createdAt.toISOString() };
    const provider = { id: 'provider-1-user', name: 'Provider', email: 'provider@example.test', role: 'provider' as const, createdAt: createdAt.toISOString() };

    const messages = await store.listRequestMessages('request-1', consumer);
    expect(messages[0]).toMatchObject({ id: 'message-1', senderName: 'Consumer', body: 'Hello' });
    const sent = await store.sendRequestMessage({ requestId: 'request-1', actor: provider, body: 'Reply' });
    expect(sent.senderId).toBe(provider.id);
    expect(messageCreate.mock.calls[0][0].data).toMatchObject({ requestId: 'request-1', senderUserId: provider.id, body: 'Reply' });

    await expect(store.listRequestMessages('request-1', { ...consumer, id: 'other-consumer' })).rejects.toMatchObject({ statusCode: 403 });
  });

  it('returns no phone when the additive contact column is not deployed', async () => {
    const missingColumn = Object.assign(new Error('column ProviderProfile.contactPhone does not exist'), { code: 'P2022' });
    const store = new PrismaStore({ providerProfile: { findUnique: vi.fn().mockRejectedValue(missingColumn) } });
    await expect(store.getProviderContactPhone('provider-1')).resolves.toBeUndefined();
  });
});

describe('PrismaStore provider registration boundaries', () => {
  it('creates provider signups using stable schema fields and persists the entered phone', async () => {
    const create = vi.fn().mockResolvedValue({ id: 'new-user', email: 'new-provider@example.com' });
    const findUnique = vi.fn()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({
        id: 'new-user', name: 'New provider', email: 'new-provider@example.com', role: 'PROVIDER', createdAt,
        consumerProfile: null, providerProfile: { id: 'new-provider-profile' },
      });
    const providerFindUnique = vi.fn().mockResolvedValue({ id: 'new-provider-profile' });
    const store = new PrismaStore(transactionalDb({
      user: { findUnique, create },
      providerProfile: { findUnique: providerFindUnique },
      verificationRecord: { create: vi.fn().mockResolvedValue({}) },
      auditLog: { create: vi.fn().mockResolvedValue({}) },
    }));
    const provider = {
      name: 'New provider', description: 'Awaiting platform review before onboarding.', category: 'Solar', contactPhone: '+2348012345678',
      serviceAreas: [{ state: 'Lagos', cities: ['Ikeja'] }], residential: true, commercial: false,
      available: true, regulatoryNote: 'Platform review only. No regulatory licence is claimed.',
    } as ProviderInput;

    await expect(store.createUser({
      name: 'New provider', email: 'new-provider@example.com', passwordHash: 'hash', role: 'provider', provider,
    })).resolves.toMatchObject({ id: 'new-user', providerId: 'new-provider-profile' });

    expect(create).toHaveBeenCalledTimes(1);
    const profile = create.mock.calls[0][0].data.providerProfile.create;
    expect(profile.serviceAreas.create).toEqual([{ state: 'Lagos', city: 'Ikeja' }]);
    expect(profile.contactPhone).toBe('+2348012345678');
    expect(profile).not.toHaveProperty('headquartersState');
    expect(profile).not.toHaveProperty('stellarNetwork');
    expect(profile).not.toHaveProperty('evidence');
    expect(providerFindUnique).toHaveBeenCalledWith({ where: { userId: 'new-user' }, select: { id: true } });
  });

  it('falls back without the optional phone only when that column is absent', async () => {
    const missingPhoneColumn = Object.assign(new Error('column ProviderProfile.contactPhone does not exist'), { code: 'P2022' });
    const create = vi.fn()
      .mockRejectedValueOnce(missingPhoneColumn)
      .mockResolvedValueOnce({ id: 'new-user', email: 'new-provider@example.com' });
    const findUnique = vi.fn()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({
        id: 'new-user', name: 'New provider', email: 'new-provider@example.com', role: 'PROVIDER', createdAt,
        consumerProfile: null, providerProfile: { id: 'new-provider-profile' },
      });
    const store = new PrismaStore(transactionalDb({
      user: { findUnique, create },
      providerProfile: { findUnique: vi.fn().mockResolvedValue({ id: 'new-provider-profile' }) },
      verificationRecord: { create: vi.fn().mockResolvedValue({}) },
      auditLog: { create: vi.fn().mockResolvedValue({}) },
    }));
    const provider = {
      name: 'New provider', description: 'Awaiting platform review before onboarding.', category: 'Solar', contactPhone: '+2348012345678',
      serviceAreas: [{ state: 'Lagos', cities: ['Ikeja'] }], residential: true, commercial: false,
      available: true, regulatoryNote: 'Platform review only. No regulatory licence is claimed.',
    } as ProviderInput;

    await store.createUser({ name: 'New provider', email: 'new-provider@example.com', passwordHash: 'hash', role: 'provider', provider });
    expect(create).toHaveBeenCalledTimes(2);
    expect(create.mock.calls[0][0].data.providerProfile.create.contactPhone).toBe('+2348012345678');
    expect(create.mock.calls[1][0].data.providerProfile.create).not.toHaveProperty('contactPhone');
  });

  it('persists submitted availability but never accepts a registration wallet key', async () => {
    const forgedKey = Keypair.random().publicKey();
    const providerInput = {
      name: 'New provider', description: 'Awaiting platform review before onboarding.', category: 'Solar',
      serviceAreas: [{ state: 'Lagos', cities: ['Ikeja'] }], residential: true, commercial: false,
      available: false, regulatoryNote: 'Awaiting platform document review.', stellarPublicKey: forgedKey,
    } as ProviderInput & { stellarPublicKey: string };
    const createUser = vi.fn().mockResolvedValue({ id: 'new-user', email: 'new-provider@example.com' });
    const db = {
      user: {
        findUnique: vi.fn()
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce({
            id: 'new-user', name: 'New provider', email: 'new-provider@example.com', role: 'PROVIDER', createdAt,
            consumerProfile: null, providerProfile: { id: 'new-provider-profile' },
          }),
        create: createUser,
      },
      providerProfile: { findUnique: vi.fn().mockResolvedValue({ id: 'new-provider-profile' }) },
      verificationRecord: { create: vi.fn().mockResolvedValue({}) },
      auditLog: { create: vi.fn().mockResolvedValue({}) },
    };
    const store = new PrismaStore(transactionalDb(db));

    const created = await store.createUser({
      name: 'New provider', email: 'new-provider@example.com', passwordHash: 'hash', role: 'provider', provider: providerInput,
    });

    const nestedProfile = createUser.mock.calls[0][0].data.providerProfile.create;
    expect(nestedProfile.available).toBe(false);
    expect(nestedProfile.stellarPublicKey).toBeNull();
    expect(nestedProfile).not.toHaveProperty('stellarNetwork');
    expect(nestedProfile).not.toHaveProperty('stellarWalletVerified');
    expect(created.providerId).toBe('new-provider-profile');
  });
});
