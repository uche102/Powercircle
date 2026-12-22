import { describe, expect, it, vi } from 'vitest';
import { Keypair } from '@stellar/stellar-sdk';
import { PrismaStore } from './prisma-store';
import type { ProviderInput } from '../types';

const createdAt = new Date('2026-12-21T00:00:00.000Z');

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
