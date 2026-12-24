import { describe, expect, it } from 'vitest';
import { Keypair } from '@stellar/stellar-sdk';
import { DemoStore } from './demo-store';
import { DomainError } from './errors';
import { TESTNET_DEMO_PLAN_ID, TESTNET_DEMO_PROVIDER_ID } from './demo-records';
import { TESTNET_DEMO_RECEIVER, isValidStellarAddress } from './stellar';

const consumer = async (store: DemoStore) => (await store.findUserById('demo-consumer'))!;
const provider = async (store: DemoStore) => (await store.findUserById('demo-user-greengrid'))!;

async function authorizeWallet(store: DemoStore, providerId: string, actorId: string, key = Keypair.random().publicKey()) {
  const actor = (await store.findUserById(actorId))!;
  await store.updateProviderWallet({ providerId, actor, stellarPublicKey: key, stellarNetwork: 'testnet' });
  return key;
}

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

  it('allows requests to available providers while their verification status remains Not verified', async () => {
    const store = new DemoStore();
    const listing = (await store.getProvider('demo-provider-greengrid'))!;
    await store.updateProvider('demo-user-greengrid', { ...listing, available: true, verification: 'Pending verification' });
    const request = await store.createRequest({
      consumer: await consumer(store), providerId: listing.id, planId: listing.plans[0].id,
      state: 'Enugu', city: 'Enugu', address: 'Consumer-selected address',
    });
    expect(request.status).toBe('Pending');
    expect((await store.getProvider(listing.id))?.verification).toBe('Pending verification');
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

  it('lets a provider account manage requests for its owned listings and blocks other providers', async () => {
    const store = new DemoStore();
    const request = await store.createRequest({ consumer: await consumer(store), providerId: 'demo-provider-greengrid', planId: 'demo-plan-greengrid-monthly', state: 'Enugu', city: 'Enugu', address: 'Demo address' });
    const owner = { ...(await provider(store)), providerId: undefined, providerIds: ['demo-provider-greengrid'] };
    const other = { ...(await provider(store)), providerId: undefined, providerIds: ['demo-provider-solar'] };
    expect((await store.listRequests(owner)).map((item) => item.id)).toContain(request.id);
    expect((await store.listRequests(other)).map((item) => item.id)).not.toContain(request.id);
    await store.transitionRequest(request.id, 'Accepted', owner);
    await expect(store.transitionRequest(request.id, 'Rejected', other)).rejects.toThrow('You cannot manage this provider request.');
  });

  it('supports request-scoped in-app messages only for the consumer and assigned provider', async () => {
    const store = new DemoStore();
    const consumerUser = await consumer(store); const providerUser = await provider(store);
    const request = await store.createRequest({ consumer: consumerUser, providerId: 'demo-provider-greengrid', planId: 'demo-plan-greengrid-monthly', state: 'Enugu', city: 'Enugu', address: 'Demo address' });

    const first = await store.sendRequestMessage({ requestId: request.id, actor: consumerUser, body: 'Please confirm the request details.' });
    const reply = await store.sendRequestMessage({ requestId: request.id, actor: providerUser, body: 'We received your request.' });
    expect(first.senderName).toBe(consumerUser.name);
    expect((await store.listRequestMessages(request.id, providerUser)).map((item) => item.id)).toEqual([first.id, reply.id]);
    await expect(store.listRequestMessages(request.id, await store.findUserById('demo-admin')!)).rejects.toBeInstanceOf(DomainError);

    await store.transitionRequest(request.id, 'Rejected', providerUser);
    await expect(store.sendRequestMessage({ requestId: request.id, actor: consumerUser, body: 'Follow-up' })).rejects.toThrow('conversation is closed');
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

  it('sends Testnet transfers to an available unverified provider configured wallet', async () => {
    const store = new DemoStore();
    const listing = (await store.getProvider('demo-provider-greengrid'))!;
    const providerUser = await provider(store);
    const consumerUser = await consumer(store);
    const destination = await authorizeWallet(store, listing.id, providerUser.id);
    await store.updateProvider(providerUser.id, { ...listing, available: true, verification: 'Pending verification' });
    const source = Keypair.random().publicKey();
    const quote = await store.createStellarQuote({ consumer: consumerUser, providerId: listing.id, planId: listing.plans[0].id, source });
    expect(quote.destination).toBe(destination);
    const payment = await store.createDirectStellarPayment({ consumer: consumerUser, providerId: listing.id, planId: quote.planId, source, quote });
    expect(payment.stellarDestination).toBe(destination);
    expect(payment.providerVerification).toBe('Pending verification');
  });

  it('allows a pending but available provider listing in shared Testnet demos without using its wallet', async () => {
    const store = new DemoStore();
    const profile = (await store.getProvider('demo-provider-greengrid'))!;
    const consumerUser = await consumer(store);
    const source = Keypair.random().publicKey();
    const quote = await store.createStellarQuote({ consumer: consumerUser, providerId: profile.id, planId: profile.plans[0].id, source });
    await store.updateProvider('demo-user-greengrid', { ...profile, available: true, verification: 'Pending verification', stellarPublicKey: undefined, stellarWalletVerified: false });
    const payment = await store.createDirectStellarPayment({ consumer: consumerUser, providerId: profile.id, planId: quote.planId, source, quote });
    expect(payment.stellarDestination).toBe(TESTNET_DEMO_RECEIVER);
    expect(payment.providerId).toBe(profile.id);
    expect(payment.stellarDestination).not.toBe(profile.stellarPublicKey);
  });

  it('binds request quotes and payments to the configured shared Testnet destination without a provider wallet', async () => {
    const store = new DemoStore();
    const source = Keypair.random().publicKey();
    const quote = await store.createStellarQuote({ consumer: await consumer(store), requestId: 'demo-request-active', source });
    const payment = await store.createStellarPayment({ consumer: await consumer(store), requestId: 'demo-request-active', source, amountAsset: '1', quote });
    expect(quote.destination).toBe(TESTNET_DEMO_RECEIVER);
    expect(payment.stellarDestination).toBe(TESTNET_DEMO_RECEIVER);
    expect(isValidStellarAddress(TESTNET_DEMO_RECEIVER)).toBe(true);
    expect(payment.stellarSource).toBe(source);
  });

  it('keeps non-blockchain demo payment records separate from verified payments', async () => {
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
    await authorizeWallet(store, 'demo-provider-greengrid', 'demo-user-greengrid');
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
    await authorizeWallet(store, 'demo-provider-greengrid', 'demo-user-greengrid');
    const payment = await store.createStellarPayment({ consumer: await consumer(store), requestId: 'demo-request-active', source: Keypair.random().publicKey(), amountAsset: '1' });
    const hash = 'c'.repeat(64);
    await store.updatePayment(payment.id, { status: 'Submitted', stellarTxHash: hash, expectedStatus: 'Pending', expectedTxHash: null });
    const pending = await store.updatePayment(payment.id, { status: 'Verification pending', expectedStatus: 'Submitted', expectedTxHash: hash });
    expect(pending.status).toBe('Verification pending');
    expect(pending.stellarTxHash).toBe(hash);
  });

  it('configures only the labelled Testnet demo receiving wallet through authorized setup', async () => {
    const store = new DemoStore();
    const demo = (await store.getProvider(TESTNET_DEMO_PROVIDER_ID))!;
    expect(demo.testnetDemo).toBe(true);
    expect(demo.stellarPublicKey).toBeUndefined();
    expect(demo.serviceAreas).toHaveLength(0);
    expect(demo.plans.find((plan) => plan.id === TESTNET_DEMO_PLAN_ID)?.priceNGN).toBe(5000);
    const destination = await authorizeWallet(store, demo.id, 'demo-admin');
    const source = Keypair.random().publicKey();
    const quote = await store.createStellarQuote({ consumer: await consumer(store), providerId: demo.id, planId: TESTNET_DEMO_PLAN_ID, source });
    const payment = await store.createDirectStellarPayment({ consumer: await consumer(store), providerId: demo.id, planId: TESTNET_DEMO_PLAN_ID, source, quote });
    expect(payment.stellarDestination).toBe(destination);
    expect(payment.providerTestnetDemo).toBe(true);
    expect(payment.paymentType).toBe('direct');
    expect(payment.planId).toBe(TESTNET_DEMO_PLAN_ID);
    expect(payment.amountNGN).toBe(5000);
  });

  it('creates a direct Testnet payment from a selected plan and backend quote', async () => {
    const store = new DemoStore();
    const profile = (await store.getProvider('demo-provider-greengrid'))!;
    const destination = await authorizeWallet(store, profile.id, 'demo-user-greengrid');
    const source = Keypair.random().publicKey();
    const plan = profile.plans.find((item) => item.id === 'demo-plan-greengrid-monthly')!;
    const quote = await store.createStellarQuote({ consumer: await consumer(store), providerId: profile.id, planId: plan.id, source });
    const payment = await store.createDirectStellarPayment({ consumer: await consumer(store), providerId: profile.id, planId: plan.id, source, quote });
    expect(payment.paymentType).toBe('direct');
    expect(payment.requestId).toBeUndefined();
    expect(payment.planId).toBe(plan.id);
    expect(payment.amountNGN).toBe(plan.priceNGN);
    expect(payment.amountAsset).toBe(quote.amountXlm);
    expect(payment.stellarSource).toBe(source);
    expect(payment.stellarDestination).toBe(destination);
    expect(payment.providerName).toBe(profile.name);
    expect(payment.providerCategory).toBe(profile.category);
    expect(payment.providerVerification).toBe(profile.verification);
    expect((await store.listPayments(await consumer(store))).find((item) => item.id === payment.id)?.stellarDestination).toBe(destination);
  });

  it('does not require provider wallets for shared-recipient quotes and still rejects malformed wallet updates', async () => {
    const store = new DemoStore();
    const profile = (await store.getProvider('demo-provider-greengrid'))!;
    const consumerUser = await consumer(store);
    const source = Keypair.random().publicKey();
    const actor = await provider(store);
    await store.updateProviderWallet({ userId: 'demo-user-greengrid', actor, stellarPublicKey: '', stellarNetwork: 'testnet' });
    expect((await store.createStellarQuote({ consumer: consumerUser, providerId: profile.id, planId: profile.plans[0].id, source })).destination).toBe(TESTNET_DEMO_RECEIVER);
    await expect(store.updateProviderWallet({ userId: 'demo-user-greengrid', actor, stellarPublicKey: 'not-a-stellar-public-key', stellarNetwork: 'testnet' })).rejects.toThrow('valid Stellar public address');
  });

  it('uses the selected plan and authorized wallet for current request prerequisites', async () => {
    const store = new DemoStore();
    const consumerUser = await consumer(store);
    const profile = (await store.getProvider('demo-provider-greengrid'))!;
    await authorizeWallet(store, profile.id, 'demo-user-greengrid');
    await store.updateProviderWallet({ userId: 'demo-user-greengrid', actor: await provider(store), stellarPublicKey: '', stellarNetwork: 'testnet' });
    await store.updatePlan('demo-user-greengrid', 'demo-plan-greengrid-prepaid', { priceNGN: 0 });

    const listed = (await store.listRequests(consumerUser)).find((request) => request.id === 'demo-request-active');
    expect(listed?.providerHasConfirmedPrice).toBe(false);
    expect(listed?.providerStellarConfigured).toBe(false);
    expect(listed?.providerStellarWalletValidated).toBe(false);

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

  it('preserves the authorized wallet during ordinary profile saves', async () => {
    const store = new DemoStore();
    const destination = await authorizeWallet(store, 'demo-provider-greengrid', 'demo-user-greengrid');
    const profile = (await store.getProvider('demo-provider-greengrid'))!;
    const updated = await store.updateProvider('demo-user-greengrid', { ...profile, name: 'GreenGrid updated' });
    expect(updated.stellarPublicKey).toBe(destination);
    expect(updated.stellarWalletVerified).toBe(true);
    expect(updated.stellarWalletCheckedAt).toBeDefined();
  });

  it('labels providers, reviews, and verification history created in the demo store as fictional', async () => {
    const store = new DemoStore();
    const createdUser = await store.createUser({
      name: 'New Demo Provider', email: 'new-demo@example.com', passwordHash: '', role: 'provider',
      provider: {
        name: 'New Demo Provider', description: 'Fictional provider created only for demonstration.',
        category: 'Solar', serviceAreas: [{ state: 'Lagos', cities: ['Ikeja'] }],
        residential: true, commercial: true, available: true, regulatoryNote: 'Fictional demo status only.',
        stellarPublicKey: Keypair.random().publicKey(),
      },
    });
    const createdProvider = (await store.getProviderByUser(createdUser.id))!;
    expect(createdProvider.demo).toBe(true);
    expect(createdProvider.stellarPublicKey).toBeUndefined();
    expect(createdProvider.stellarWalletVerified).toBeFalsy();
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
