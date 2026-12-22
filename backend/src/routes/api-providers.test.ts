import express, { type NextFunction, type Request, type Response } from 'express';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DomainError } from '../lib/errors';
import { PrismaStore } from '../lib/prisma-store';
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

async function startApi(store: PrismaStore): Promise<string> {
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

describe('PostgreSQL demo provider propagation', () => {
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
