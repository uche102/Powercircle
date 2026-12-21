import { describe, expect, it } from 'vitest';
import { DemoStore } from './demo-store';
import { DomainError } from './errors';

const consumer = async (store: DemoStore) => (await store.findUserById('demo-consumer'))!;
const provider = async (store: DemoStore) => (await store.findUserById('demo-user-greengrid'))!;

describe('PowerCircle marketplace rules', () => {
  it('filters discovery by the exact listed state and city', async () => {
    const store = new DemoStore();
    const enugu = await store.listProviders({ state: 'Enugu', city: 'Enugu' });
    expect(enugu.map((provider) => provider.id)).toContain('demo-provider-greengrid');
    expect(enugu.map((provider) => provider.id)).toContain('demo-provider-enugu-sun');
    const lagosOnly = await store.listProviders({ state: 'Lagos', city: 'Lekki' });
    expect(lagosOnly.map((provider) => provider.id)).not.toContain('demo-provider-enugu-sun');
  });

  it('does not allow a request outside provider coverage', async () => {
    const store = new DemoStore();
    await expect(store.createRequest({ consumer: await consumer(store), providerId: 'demo-provider-greengrid', planId: 'demo-plan-greengrid-monthly', state: 'Kano', city: 'Kano', address: 'Demo address' })).rejects.toBeInstanceOf(DomainError);
  });

  it('runs the request lifecycle and creates a subscription only on activation', async () => {
    const store = new DemoStore();
    const consumerUser = await consumer(store); const providerUser = await provider(store);
    const request = await store.createRequest({ consumer: consumerUser, providerId: 'demo-provider-greengrid', planId: 'demo-plan-greengrid-monthly', state: 'Enugu', city: 'Enugu', address: 'Demo address' });
    expect(request.status).toBe('Pending');
    await expect(store.transitionRequest(request.id, 'Accepted', consumerUser)).rejects.toBeInstanceOf(DomainError);
    await store.transitionRequest(request.id, 'Accepted', providerUser);
    expect((await store.listSubscriptions(consumerUser)).some((item) => item.requestId === request.id)).toBe(false);
    await store.transitionRequest(request.id, 'Active', providerUser);
    expect((await store.listSubscriptions(consumerUser)).some((item) => item.requestId === request.id && item.status === 'Active')).toBe(true);
  });

  it('does not allow requests for a paused service', async () => {
    const store = new DemoStore();
    await store.updateService('demo-user-greengrid', 'demo-service-greengrid-home', { available: false });
    await expect(store.createRequest({ consumer: await consumer(store), providerId: 'demo-provider-greengrid', planId: 'demo-plan-greengrid-monthly', state: 'Enugu', city: 'Enugu', address: 'Demo address' })).rejects.toBeInstanceOf(DomainError);
  });

  it('lets a consumer end their own subscription and cancels the related request', async () => {
    const store = new DemoStore();
    const consumerUser = await consumer(store);
    const updated = await store.updateSubscription('demo-subscription-active', 'Ended', consumerUser);
    expect(updated.status).toBe('Ended');
    const requests = await store.listRequests(consumerUser);
    expect(requests.find((request) => request.id === 'demo-request-active')?.status).toBe('Cancelled');
  });

  it('requires document metadata for platform verification', async () => {
    const store = new DemoStore();
    const admin = (await store.findUserById('demo-admin'))!;
    await expect(store.verifyProvider({ providerId: 'demo-provider-enugu-sun', status: 'Verified (platform)', note: 'No evidence', documents: [], reviewer: admin })).rejects.toBeInstanceOf(DomainError);
  });

  it('does not prepare a chain payment for a demo provider without a configured destination', async () => {
    const store = new DemoStore();
    await expect(store.createStellarPayment({ consumer: await consumer(store), requestId: 'demo-request-active', source: 'consumer-test', amountAsset: '1' })).rejects.toThrow('no Stellar destination');
  });

  it('keeps demo payment records explicitly separate from verified payments', async () => {
    const store = new DemoStore();
    const consumerUser = await consumer(store);
    const payment = await store.createDemoPayment({ consumer: consumerUser, requestId: 'demo-request-active' });
    expect(payment.status).toBe('Demo recorded');
    expect(payment.demo).toBe(true);
    expect(payment.stellarTxHash).toBeUndefined();
    const pending = await store.createRequest({ consumer: consumerUser, providerId: 'demo-provider-greengrid', planId: 'demo-plan-greengrid-monthly', state: 'Enugu', city: 'Enugu', address: 'Demo address' });
    await expect(store.createDemoPayment({ consumer: consumerUser, requestId: pending.id })).rejects.toBeInstanceOf(DomainError);
  });
});
