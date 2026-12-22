import { describe, expect, it } from 'vitest';
import { Keypair } from '@stellar/stellar-sdk';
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

  it('does not allow reviews for an unonboarded or unverified provider', async () => {
    const store = new DemoStore();
    await expect(store.createReview({
      consumer: await consumer(store), providerId: 'demo-provider-enugu-sun', rating: 5, comment: 'A review must not be created.',
    })).rejects.toThrow('Reviews are unavailable');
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

  it('rejects payment preparation for an unonboarded provider even with a destination and plan', async () => {
    const store = new DemoStore();
    const profile = (await store.getProvider('demo-provider-greengrid'))!;
    await store.updateProvider('demo-user-greengrid', {
      ...profile, available: false, verification: 'Pending verification',
      stellarPublicKey: Keypair.random().publicKey(),
    });
    await expect(store.createStellarPayment({
      consumer: await consumer(store), requestId: 'demo-request-active', source: Keypair.random().publicKey(), amountAsset: '1',
    })).rejects.toThrow('not onboarded and verified');
    await expect(store.createDirectStellarPayment({
      consumer: await consumer(store), providerId: profile.id, source: Keypair.random().publicKey(), amountAsset: '1',
    })).rejects.toThrow('not onboarded and verified');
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

  it('snapshots the selected plan and makes payment hashes immutable and unique', async () => {
    const store = new DemoStore();
    const profile = (await store.getProvider('demo-provider-greengrid'))!;
    await store.updateProvider('demo-user-greengrid', { ...profile, stellarPublicKey: Keypair.random().publicKey() });
    const input = { consumer: await consumer(store), requestId: 'demo-request-active', source: Keypair.random().publicKey(), amountAsset: '1' };
    const first = await store.createStellarPayment(input);
    const second = await store.createStellarPayment(input);
    expect(first.planId).toBe('demo-plan-greengrid-prepaid');
    expect(first.planName).toBe('Prepaid energy top-up');
    const hash = 'a'.repeat(64);
    await expect(store.updatePayment(first.id, { status: 'Verified', stellarTxHash: hash, expectedStatus: 'Pending', expectedTxHash: null })).rejects.toThrow('Cannot change');
    await expect(store.updatePayment(first.id, { status: 'Submitted', expectedStatus: 'Pending', expectedTxHash: null })).rejects.toThrow('requires a backend-recorded transaction hash');
    await store.updatePayment(first.id, { status: 'Submitted', stellarTxHash: hash, expectedStatus: 'Pending', expectedTxHash: null });
    await expect(store.updatePayment(second.id, { status: 'Submitted', stellarTxHash: hash, expectedStatus: 'Pending', expectedTxHash: null })).rejects.toThrow('already attached');
    await expect(store.updatePayment(first.id, { status: 'Verified', stellarTxHash: 'b'.repeat(64), expectedStatus: 'Submitted', expectedTxHash: hash })).rejects.toThrow('immutable');
    const verified = await store.updatePayment(first.id, { status: 'Verified', stellarTxHash: hash, expectedStatus: 'Submitted', expectedTxHash: hash });
    expect(verified.status).toBe('Verified');
    await expect(store.updatePayment(first.id, { status: 'Failed', expectedStatus: 'Verified', expectedTxHash: hash })).rejects.toThrow('cannot be changed');
  });

  it('retains an uncertain transaction as verification pending', async () => {
    const store = new DemoStore();
    const profile = (await store.getProvider('demo-provider-greengrid'))!;
    await store.updateProvider('demo-user-greengrid', { ...profile, stellarPublicKey: Keypair.random().publicKey() });
    const payment = await store.createStellarPayment({ consumer: await consumer(store), requestId: 'demo-request-active', source: Keypair.random().publicKey(), amountAsset: '1' });
    const hash = 'c'.repeat(64);
    await store.updatePayment(payment.id, { status: 'Submitted', stellarTxHash: hash, expectedStatus: 'Pending', expectedTxHash: null });
    const pending = await store.updatePayment(payment.id, { status: 'Verification pending', expectedStatus: 'Submitted', expectedTxHash: hash });
    expect(pending.status).toBe('Verification pending');
    expect(pending.stellarTxHash).toBe(hash);
  });

  it('creates a direct Testnet payment without a request or naira amount', async () => {
    const store = new DemoStore();
    const profile = (await store.getProvider('demo-provider-greengrid'))!;
    const destination = Keypair.random().publicKey();
    await store.updateProvider('demo-user-greengrid', { ...profile, stellarPublicKey: destination });
    const source = Keypair.random().publicKey();

    const payment = await store.createDirectStellarPayment({
      consumer: await consumer(store), providerId: profile.id, source, amountAsset: '2.5',
    });

    expect(payment.paymentType).toBe('direct');
    expect(payment.requestId).toBeUndefined();
    expect(payment.planId).toBeUndefined();
    expect(payment.amountNGN).toBeNull();
    expect(payment.amountAsset).toBe('2.5');
    expect(payment.stellarSource).toBe(source);
    expect(payment.stellarDestination).toBe(destination);
    expect(payment.providerName).toBe(profile.name);
    expect(payment.providerCategory).toBe(profile.category);
    expect(payment.providerVerification).toBe(profile.verification);
    expect((await store.listPayments(await consumer(store))).find((item) => item.id === payment.id)?.stellarDestination).toBe(destination);
  });

  it('rejects missing and malformed direct-payment receiving addresses', async () => {
    const store = new DemoStore();
    const profile = (await store.getProvider('demo-provider-greengrid'))!;
    const consumerUser = await consumer(store);
    const source = Keypair.random().publicKey();

    await store.updateProvider('demo-user-greengrid', { ...profile, stellarPublicKey: undefined });
    await expect(store.createDirectStellarPayment({ consumer: consumerUser, providerId: profile.id, source, amountAsset: '1' })).rejects.toThrow('no Stellar destination');

    await store.updateProvider('demo-user-greengrid', { ...profile, stellarPublicKey: 'not-a-stellar-public-key' });
    await expect(store.createDirectStellarPayment({ consumer: consumerUser, providerId: profile.id, source, amountAsset: '1' })).rejects.toThrow('destination is invalid');
  });

  it('uses the selected plan and a valid destination for current request prerequisites', async () => {
    const store = new DemoStore();
    const consumerUser = await consumer(store);
    const profile = (await store.getProvider('demo-provider-greengrid'))!;
    await store.updateProvider('demo-user-greengrid', { ...profile, stellarPublicKey: 'not-a-stellar-public-key' });
    await store.updatePlan('demo-user-greengrid', 'demo-plan-greengrid-prepaid', { priceNGN: 0 });

    const listed = (await store.listRequests(consumerUser)).find((request) => request.id === 'demo-request-active');
    expect(listed?.providerHasConfirmedPrice).toBe(false);
    expect(listed?.providerStellarConfigured).toBe(false);

    const created = await store.createRequest({
      consumer: consumerUser, providerId: profile.id, planId: 'demo-plan-greengrid-monthly',
      state: 'Enugu', city: 'Enugu', address: 'Demo address',
    });
    expect(created.providerHasConfirmedPrice).toBe(true);
    expect(created.providerStellarConfigured).toBe(false);
    const transitioned = await store.transitionRequest(created.id, 'Accepted', await provider(store));
    expect(transitioned.providerHasConfirmedPrice).toBe(true);
    expect(transitioned.providerStellarConfigured).toBe(false);
  });

  it('labels providers, reviews, and verification history created in the demo store as fictional', async () => {
    const store = new DemoStore();
    const createdUser = await store.createUser({
      name: 'New Demo Provider', email: 'new-demo@example.com', passwordHash: '', role: 'provider',
      provider: {
        name: 'New Demo Provider', description: 'Fictional provider created only for demonstration.',
        category: 'Solar', serviceAreas: [{ state: 'Lagos', cities: ['Ikeja'] }],
        residential: true, commercial: true, available: true, regulatoryNote: 'Fictional demo status only.',
      },
    });
    const createdProvider = (await store.getProviderByUser(createdUser.id))!;
    expect(createdProvider.demo).toBe(true);
    const admin = (await store.findUserById('demo-admin'))!;
    await store.verifyProvider({
      providerId: createdProvider.id, status: 'Verified (platform)', note: 'Fictional demo review.',
      documents: [{ name: 'DEMONSTRATION document', type: 'demo' }], reviewer: admin,
    });
    const review = await store.createReview({
      consumer: await consumer(store), providerId: createdProvider.id, rating: 5, comment: 'Fictional demo review.',
    });
    expect(review.demo).toBe(true);
    expect((await store.listVerificationRecords(createdProvider.id)).every((record) => record.demo)).toBe(true);
  });
});
