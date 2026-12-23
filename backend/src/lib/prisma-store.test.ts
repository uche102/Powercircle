import { describe, expect, it, vi } from 'vitest';
import { Keypair } from '@stellar/stellar-sdk';
import { PrismaStore } from './prisma-store';
import type { ProviderInput } from '../types';

const createdAt = new Date('2026-12-21T00:00:00.000Z');

describe('PrismaStore authentication schema compatibility', () => {
  it('returns a consumer registration from stable columns without a broad post-create provider include', async () => {
    const findUnique = vi.fn()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({
        id: 'consumer-1', name: 'Consumer', email: 'consumer@example.com', role: 'CONSUMER', createdAt,
        consumerProfile: { state: 'Lagos', city: 'Ikeja' }, providerProfile: null,
      });
    const store = new PrismaStore({
      user: { findUnique, create: vi.fn().mockResolvedValue({ id: 'consumer-1', email: 'consumer@example.com' }) },
      auditLog: { create: vi.fn().mockResolvedValue({}) },
    });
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
});

describe('PrismaStore provider registration boundaries', () => {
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
    const store = new PrismaStore(db);

    const created = await store.createUser({
      name: 'New provider', email: 'new-provider@example.com', passwordHash: 'hash', role: 'provider', provider: providerInput,
    });

    const nestedProfile = createUser.mock.calls[0][0].data.providerProfile.create;
    expect(nestedProfile.available).toBe(false);
    expect(nestedProfile.stellarPublicKey).toBeNull();
    expect(nestedProfile.stellarWalletVerified).toBe(false);
    expect(created.providerId).toBe('new-provider-profile');
  });
});
