import { randomUUID } from 'node:crypto';
import { DEMO_PROVIDERS, DEMO_REVIEWS, TESTNET_DEMO_PROVIDER } from './demo-data.js';
import { DomainError } from './errors.js';
import { isTestnetDemoProviderRecord, TESTNET_DEMO_PROVIDER_USER_ID } from './demo-records.js';
import { canUseListedCoverage, filterProvidersByLocation, normalizeServiceAreas } from './provider-coverage.js';
import {
  assertConfirmedPlanPrice, assertProviderPaymentEligibility, canTransitionPayment, paymentRequiresTransactionHash,
} from './payment.js';
import { isValidStellarAddress, normalizeStellarAmount, providerTestnetDestination } from './stellar.js';
import {
  assertQuoteNotExpired, convertNgNToXlm, DEFAULT_NETWORK_FEE_STROOPS,
} from './quotes.js';
import { formatStellarUnits } from './xlm.js';
import type {
  AuditEntry, AuthUser, Complaint, ConnectionRequest, RequestMessage, Payment, PaymentQuote, PaymentUpdate, Plan, PlanInput,
  ConsumerWalletConnection, Provider, ProviderFilters, ProviderInput, ProviderProjectEvidence, ProviderProjectEvidenceInput, RequestStatus, Review, Service, ServiceInput,
  Store, Subscription, User, ProviderVerificationDocument, VerificationRecord, VerificationStatus, SorobanInvocation,
  SorobanPaymentStatus, SorobanRecord,
} from '../types.js';
import {
  assertSorobanInvocationTransition, assertSorobanTransition, optionalSorobanHash, sorobanReferenceForPayment,
  validSorobanHash, validateSorobanReference,
} from './soroban-record.js';

type StoredUser = AuthUser;

const clone = <T>(value: T): T => structuredClone(value);
const now = () => new Date().toISOString();
const id = (prefix: string) => `${prefix}-${randomUUID()}`;
const publicUser = ({ passwordHash: _passwordHash, ...user }: StoredUser): User => clone(user);

function demoEvidence(input: ProviderProjectEvidenceInput[] = []): ProviderProjectEvidence[] {
  const timestamp = now();
  return input.map((item) => ({
    ...clone(item), id: id('evidence'), projectStatus: item.projectStatus ?? 'documented',
    locationPrecision: item.locationPrecision ?? (item.community ? 'community' : item.lga ? 'lga' : 'state'),
    checkedAt: item.checkedAt ?? timestamp, createdAt: timestamp, updatedAt: timestamp,
  }));
}

function flatten(provider: Provider) {
  provider.plans = provider.services.flatMap((service) => service.plans);
  provider.requirements = [...new Set(provider.services.flatMap((service) => service.requirements))];
}

export class DemoStore implements Store {
  readonly mode = 'demo' as const;
  private users = new Map<string, StoredUser>();
  private providers = new Map<string, Provider>();
  private requests = new Map<string, ConnectionRequest>();
  private requestMessages = new Map<string, RequestMessage[]>();
  private subscriptions = new Map<string, Subscription>();
  private payments = new Map<string, Payment>();
  private quotes = new Map<string, PaymentQuote>();
  private sorobanRecords = new Map<string, SorobanRecord>();
  private sorobanInvocations = new Map<string, SorobanInvocation>();
  private reviews: Review[] = clone(DEMO_REVIEWS);
  private complaints: Complaint[] = [];
  private verificationRecords: VerificationRecord[] = [];
  private audits: AuditEntry[] = [];
  private consumerWallets = new Map<string, ConsumerWalletConnection & { userId: string; challengeNonce?: string; challengeXdr?: string; challengeExpiresAt?: Date }>();

  constructor() {
    this.seed();
  }

  private seed() {
    const addUser = (user: StoredUser) => this.users.set(user.id, user);
    addUser({ id: 'demo-consumer', name: 'Ada Demo Consumer', email: 'consumer@demo.powercircle', passwordHash: '', role: 'consumer', state: 'Enugu', city: 'Enugu', createdAt: '2026-01-05T09:00:00.000Z' });
    addUser({ id: 'demo-admin', name: 'Platform Demo Admin', email: 'admin@demo.powercircle', passwordHash: '', role: 'admin', createdAt: '2026-01-05T09:00:00.000Z' });
    for (const provider of clone(DEMO_PROVIDERS)) {
      // Demo providers start without a destination. A provider must explicitly
      // configure a real Testnet public address before a chain payment is prepared.
      flatten(provider);
      this.providers.set(provider.id, provider);
      addUser({ id: provider.userId, name: provider.name, email: `${provider.id.replace('demo-provider-', '')}@demo.powercircle`, passwordHash: '', role: 'provider', providerId: provider.id, createdAt: '2026-01-05T09:00:00.000Z' });
      this.verificationRecords.push({ id: `demo-verification-${provider.id}`, providerId: provider.id, status: provider.verification, note: provider.regulatoryNote, documents: [{ name: 'DEMONSTRATION document', type: 'demo' }], reviewer: 'demo-admin', demo: true, createdAt: '2026-01-06T09:00:00.000Z' });
    }
    const testnetProvider = clone(TESTNET_DEMO_PROVIDER);
    flatten(testnetProvider);
    this.providers.set(testnetProvider.id, testnetProvider);
    addUser({ id: TESTNET_DEMO_PROVIDER_USER_ID, name: testnetProvider.name, email: 'powercircle-testnet@demo.powercircle', passwordHash: '', role: 'provider', providerId: testnetProvider.id, createdAt: '2026-01-05T09:00:00.000Z' });
    this.verificationRecords.push({ id: 'demo-verification-powercircle-testnet', providerId: testnetProvider.id, status: 'Verified (platform)', note: testnetProvider.regulatoryNote, documents: [{ name: 'Testnet demonstration configuration', type: 'testnet-demo' }], reviewer: 'demo-admin', demo: true, createdAt: '2026-01-06T09:00:00.000Z' });
    const pending: ConnectionRequest = {
      id: 'demo-request-pending', consumerId: 'demo-consumer', consumerName: 'Ada Demo Consumer',
      providerId: 'demo-provider-greengrid', providerName: 'GreenGrid Demo', planId: 'demo-plan-greengrid-monthly', planName: 'Home monthly plan',
      state: 'Enugu', city: 'Enugu', address: 'Demo address, Enugu', status: 'Pending', createdAt: '2026-03-10T09:00:00.000Z', updatedAt: '2026-03-10T09:00:00.000Z', note: 'Demonstration request.',
    };
    const active: ConnectionRequest = { ...pending, id: 'demo-request-active', planId: 'demo-plan-greengrid-prepaid', planName: 'Prepaid energy top-up', status: 'Active', createdAt: '2026-03-08T09:00:00.000Z', updatedAt: '2026-03-09T09:00:00.000Z' };
    this.requests.set(pending.id, pending);
    this.requests.set(active.id, active);
    this.subscriptions.set('demo-subscription-active', { id: 'demo-subscription-active', requestId: active.id, consumerId: active.consumerId, providerId: active.providerId, planName: active.planName, status: 'Active', startedAt: active.updatedAt });
    this.payments.set('demo-payment-recorded', { id: 'demo-payment-recorded', requestId: active.id, planId: active.planId, planName: active.planName, paymentType: 'request', providerName: 'GreenGrid Demo', consumerId: active.consumerId, providerId: active.providerId, amountNGN: 5000, asset: 'DEMO-NGN', amountAsset: '5000 DEMO-NGN', status: 'Demo recorded', network: 'demo', demo: true, createdAt: '2026-03-09T10:00:00.000Z' });
    this.audits.push({ id: 'demo-audit-seed', actor: 'System', action: 'Demo data seeded', detail: 'Fictional marketplace records; no real provider or supply claim.', createdAt: now() });
  }

  async findUserByEmail(email: string): Promise<AuthUser | undefined> {
    const user = [...this.users.values()].find((item) => item.email.toLowerCase() === email.toLowerCase());
    return user ? clone(user) : undefined;
  }
  async findUserById(userId: string): Promise<User | undefined> {
    const user = this.users.get(userId);
    return user ? publicUser(user) : undefined;
  }
  async createUser(input: { name: string; email: string; passwordHash: string; role: 'consumer' | 'provider' | 'admin'; state?: string; city?: string; provider?: ProviderInput }): Promise<User> {
    if ([...this.users.values()].some((user) => user.email.toLowerCase() === input.email.toLowerCase())) throw new DomainError('An account with this email already exists.', 409);
    const userId = id('user');
    const user: StoredUser = { id: userId, name: input.name, email: input.email.toLowerCase(), passwordHash: input.passwordHash, role: input.role, state: input.state, city: input.city, createdAt: now() };
    if (input.role === 'provider') {
      if (!input.provider) throw new DomainError('Provider profile details are required.', 400);
      const { stellarPublicKey: _profileWallet, ...profileInput } = clone(input.provider) as ProviderInput & { stellarPublicKey?: string };
      const provider: Provider = { id: id('provider'), userId, ...profileInput, serviceAreas: normalizeServiceAreas(input.provider.serviceAreas), evidence: demoEvidence(input.provider.evidence), verification: 'Pending verification', services: [], plans: [], requirements: [], rating: 0, reviewCount: 0, demo: true };
      flatten(provider);
      this.providers.set(provider.id, provider);
      user.providerId = provider.id;
      this.verificationRecords.push({ id: id('verification'), providerId: provider.id, status: 'Pending verification', note: 'Awaiting platform document review.', documents: [], demo: provider.demo, createdAt: now() });
    }
    this.users.set(userId, user);
    await this.addAudit(undefined, 'account.registered', `${input.role} account ${user.email}`);
    return publicUser(user);
  }
  async createProviderOwner(): Promise<User> {
    throw new DomainError('Shared provider-owner setup is available only in PostgreSQL mode.', 503);
  }
  async listProviderListings(userId: string): Promise<Provider[]> {
    return clone([...this.providers.values()].filter((provider) => provider.userId === userId));
  }
  async beginConsumerWalletLink(input: { userId: string; publicKey: string; adapter?: string; challengeNonce: string; challengeXdr: string; expiresAt: Date }): Promise<void> {
    const existing = [...this.consumerWallets.values()].find((wallet) => wallet.userId === input.userId && wallet.publicKey === input.publicKey);
    const id = existing?.id ?? `wallet-${randomUUID()}`;
    this.consumerWallets.set(id, { id, userId: input.userId, publicKey: input.publicKey, network: 'testnet', adapter: input.adapter, connected: false, createdAt: existing?.createdAt ?? now(), challengeNonce: input.challengeNonce, challengeXdr: input.challengeXdr, challengeExpiresAt: input.expiresAt });
  }
  async findConsumerWalletChallenge(userId: string, publicKey: string) {
    const wallet = [...this.consumerWallets.values()].find((item) => item.userId === userId && item.publicKey === publicKey && item.challengeNonce && item.challengeXdr && item.challengeExpiresAt);
    return wallet ? { id: wallet.id, challengeNonce: wallet.challengeNonce!, challengeXdr: wallet.challengeXdr!, challengeExpiresAt: wallet.challengeExpiresAt! } : undefined;
  }
  async completeConsumerWalletLink(input: { userId: string; publicKey: string; challengeNonce: string }): Promise<ConsumerWalletConnection> {
    const wallet = [...this.consumerWallets.values()].find((item) => item.userId === input.userId && item.publicKey === input.publicKey && item.challengeNonce === input.challengeNonce && item.challengeExpiresAt && item.challengeExpiresAt > new Date());
    if (!wallet) throw new DomainError('Wallet challenge expired or has already been used. Request a new connection challenge.', 409);
    for (const other of this.consumerWallets.values()) if (other.userId === input.userId) other.connected = false;
    wallet.connected = true; wallet.verifiedAt = now(); delete wallet.challengeNonce; delete wallet.challengeXdr; delete wallet.challengeExpiresAt;
    return { id: wallet.id, publicKey: wallet.publicKey, network: 'testnet', adapter: wallet.adapter, connected: true, verifiedAt: wallet.verifiedAt, createdAt: wallet.createdAt };
  }
  async listConsumerWallets(userId: string): Promise<ConsumerWalletConnection[]> {
    return clone([...this.consumerWallets.values()].filter((wallet) => wallet.userId === userId).map(({ challengeNonce: _nonce, challengeXdr: _xdr, challengeExpiresAt: _expiry, userId: _userId, ...wallet }) => wallet));
  }
  async disconnectConsumerWallet(userId: string, walletId: string): Promise<ConsumerWalletConnection> {
    const wallet = this.consumerWallets.get(walletId);
    if (!wallet || wallet.userId !== userId) throw new DomainError('Wallet not found.', 404);
    wallet.connected = false; delete wallet.challengeNonce; delete wallet.challengeXdr; delete wallet.challengeExpiresAt;
    const { challengeNonce: _nonce, challengeXdr: _xdr, challengeExpiresAt: _expiry, userId: _userId, ...safe } = wallet;
    return clone(safe);
  }
  async updateUserLocation(userId: string, state: string, city: string): Promise<User> {
    const user = this.users.get(userId);
    if (!user) throw new DomainError('User not found.', 404);
    user.state = state; user.city = city;
    return publicUser(user);
  }
  async listProviders(filters: ProviderFilters = {}): Promise<Provider[]> {
    let result = filterProvidersByLocation([...this.providers.values()], filters);
    if (filters.category) result = result.filter((provider) => provider.category === filters.category);
    if (filters.availability === 'available') result = result.filter((provider) => provider.available);
    if (filters.availability === 'unavailable') result = result.filter((provider) => !provider.available);
    if (filters.customer === 'residential') result = result.filter((provider) => provider.residential);
    if (filters.customer === 'commercial') result = result.filter((provider) => provider.commercial);
    if (filters.billing) result = result.filter((provider) => provider.plans.some((plan) => plan.billing === filters.billing));
    return clone(result);
  }
  async getProvider(providerId: string): Promise<Provider | undefined> {
    const provider = this.providers.get(providerId);
    return provider ? clone(provider) : undefined;
  }
  async getProviderContactPhone(providerId: string): Promise<string | undefined> {
    return this.providers.get(providerId)?.contactPhone;
  }
  async getProviderByUser(userId: string): Promise<Provider | undefined> {
    const provider = [...this.providers.values()].find((item) => item.userId === userId);
    return provider ? clone(provider) : undefined;
  }
  async updateProvider(userId: string, input: ProviderInput): Promise<Provider> {
    const provider = [...this.providers.values()].find((item) => item.userId === userId);
    if (!provider) throw new DomainError('Provider profile not found.', 404);
    // Profile edits never rotate or clear a receiving wallet. Wallet changes
    // have their own authorized, audited route and reset validation explicitly.
    const { evidence, stellarPublicKey: _profileWallet, ...profile } = clone(input) as ProviderInput & { stellarPublicKey?: string };
    Object.assign(provider, profile, { serviceAreas: normalizeServiceAreas(input.serviceAreas) });
    if (evidence !== undefined) provider.evidence = demoEvidence(evidence);
    flatten(provider);
    await this.addAudit(await this.findUserById(userId), 'provider.profile_updated', provider.name);
    return clone(provider);
  }
  async updateProviderWallet(input: { userId?: string; providerId?: string; actor: User; stellarPublicKey?: string; stellarNetwork?: string }): Promise<Provider> {
    if (!['provider', 'admin'].includes(input.actor.role)) throw new DomainError('Only providers or administrators can manage receiving wallets.', 403);
    const provider = input.providerId ? this.providers.get(input.providerId) : [...this.providers.values()].find((item) => item.userId === input.userId);
    if (!provider) throw new DomainError('Provider profile not found.', 404);
    if (input.actor.role === 'provider' && provider.userId !== input.actor.id) {
      throw new DomainError('You cannot manage another provider receiving wallet.', 403);
    }
    const key = (input.stellarPublicKey ?? '').trim();
    if (key && !isValidStellarAddress(key)) throw new DomainError('Enter a valid Stellar public address.', 400);
    if (input.stellarNetwork && input.stellarNetwork !== 'testnet') throw new DomainError('Only Stellar Testnet receiving wallets are supported.', 400);
    Object.assign(provider, {
      stellarPublicKey: key || undefined, stellarNetwork: 'testnet', stellarWalletVerified: Boolean(key), stellarWalletCheckedAt: key ? now() : undefined,
    });
    await this.addAudit(input.actor, 'provider.wallet_updated', `${provider.id}; ${key ? 'Testnet public key format/network validated' : 'receiving wallet unregistered'}`);
    return clone(provider);
  }
  async createService(userId: string, input: ServiceInput): Promise<Service> {
    const provider = [...this.providers.values()].find((item) => item.userId === userId);
    if (!provider) throw new DomainError('Provider profile not found.', 404);
    const service: Service = { id: id('service'), ...clone(input), plans: [] };
    provider.services.push(service); flatten(provider);
    return clone(service);
  }
  async updateService(userId: string, serviceId: string, input: Partial<ServiceInput>): Promise<Service> {
    const provider = [...this.providers.values()].find((item) => item.userId === userId);
    const service = provider?.services.find((item) => item.id === serviceId);
    if (!provider || !service) throw new DomainError('Service not found.', 404);
    Object.assign(service, clone(input)); flatten(provider);
    return clone(service);
  }
  async createPlan(userId: string, serviceId: string, input: PlanInput): Promise<Plan> {
    const provider = [...this.providers.values()].find((item) => item.userId === userId);
    const service = provider?.services.find((item) => item.id === serviceId);
    if (!provider || !service) throw new DomainError('Service not found.', 404);
    const plan: Plan = { id: id('plan'), ...clone(input) };
    service.plans.push(plan); flatten(provider);
    return clone(plan);
  }
  async updatePlan(userId: string, planId: string, input: Partial<PlanInput>): Promise<Plan> {
    const provider = [...this.providers.values()].find((item) => item.userId === userId);
    for (const service of provider?.services ?? []) {
      const plan = service.plans.find((item) => item.id === planId);
      if (plan && provider) { Object.assign(plan, clone(input)); flatten(provider); return clone(plan); }
    }
    throw new DomainError('Plan not found.', 404);
  }
  private withProviderPrerequisites(request: ConnectionRequest): ConnectionRequest {
    const provider = this.providers.get(request.providerId);
    const plan = provider?.plans.find((item) => item.id === request.planId);
    const destination = provider?.stellarPublicKey;
    return {
      ...request,
      providerAvailable: provider?.available,
      providerVerification: provider?.verification,
      providerHasConfirmedPrice: Boolean(plan && Number.isSafeInteger(plan.priceNGN) && plan.priceNGN > 0),
      providerStellarConfigured: Boolean(destination && isValidStellarAddress(destination)),
      providerStellarWalletValidated: Boolean(provider?.stellarNetwork === 'testnet' && provider.stellarWalletVerified
        && provider.stellarWalletCheckedAt && destination && isValidStellarAddress(destination)),
      testnetDemo: isTestnetDemoProviderRecord(provider ?? {}),
    };
  }

  async listRequests(user: User): Promise<ConnectionRequest[]> {
    let result = [...this.requests.values()];
    if (user.role === 'consumer') result = result.filter((request) => request.consumerId === user.id);
    if (user.role === 'provider') {
      const providerIds = user.providerIds?.length ? user.providerIds : user.providerId ? [user.providerId] : [];
      result = result.filter((request) => providerIds.includes(request.providerId));
    }
    return clone(result.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((request) => this.withProviderPrerequisites(request)));
  }
  async createRequest(input: { consumer: User; providerId: string; planId: string; state: string; city: string; address: string; note?: string }): Promise<ConnectionRequest> {
    if (input.consumer.role !== 'consumer') throw new DomainError('Only consumers can create requests.', 403);
    const provider = this.providers.get(input.providerId);
    if (!provider) throw new DomainError('Provider not found.', 404);
    if (!provider.available || provider.verification !== 'Verified (platform)') throw new DomainError('This demonstration provider is not available for requests.', 409);
    const plan = provider.plans.find((item) => item.id === input.planId);
    if (!plan) throw new DomainError('Plan not found.', 404);
    if (!provider.services.some((service) => service.available && service.plans.some((item) => item.id === plan.id))) throw new DomainError('This service is currently paused.', 409);
    const testnetDemo = isTestnetDemoProviderRecord(provider);
    if (!canUseListedCoverage(provider, input.state, input.city)) throw new DomainError('This provider does not list declared service coverage for the selected location.', 409);
    const request: ConnectionRequest = {
      id: id('request'), consumerId: input.consumer.id, consumerName: input.consumer.name,
      providerId: provider.id, providerName: provider.name, planId: plan.id, planName: plan.name,
      state: input.state, city: input.city, address: input.address,
      status: testnetDemo ? 'Active' : 'Pending',
      note: testnetDemo ? `Platform-owned Testnet demonstration only; no provider review, physical connection, or electricity delivery.${input.note ? ` ${input.note}` : ''}` : input.note,
      testnetDemo, createdAt: now(), updatedAt: now(),
    };
    this.requests.set(request.id, request);
    await this.addAudit(input.consumer, 'request.created', `${request.id} → ${provider.name}`);
    return clone(this.withProviderPrerequisites(request));
  }
  async transitionRequest(requestId: string, status: RequestStatus, actor: User): Promise<ConnectionRequest> {
    const request = this.requests.get(requestId);
    if (!request) throw new DomainError('Request not found.', 404);
    if (actor.role === 'provider') {
      const providerIds = actor.providerIds?.length ? actor.providerIds : actor.providerId ? [actor.providerId] : [];
      if (!providerIds.includes(request.providerId)) throw new DomainError('You cannot manage this provider request.', 403);
    }
    if (actor.role === 'consumer' && request.consumerId !== actor.id) throw new DomainError('You cannot manage this request.', 403);
    if (actor.role !== 'admin' && actor.role !== 'provider' && actor.role !== 'consumer') throw new DomainError('Not authorized.', 403);
    const allowed: Record<RequestStatus, RequestStatus[]> = { Pending: ['Accepted', 'Rejected', 'Cancelled'], Accepted: ['Active', 'Rejected', 'Cancelled', 'Completed'], Rejected: [], Active: ['Completed', 'Cancelled'], Completed: [], Cancelled: [] };
    if (!allowed[request.status].includes(status)) throw new DomainError(`Cannot change request from ${request.status} to ${status}.`, 409);
    if (actor.role === 'consumer' && !['Cancelled'].includes(status)) throw new DomainError('Consumers can only cancel their own requests.', 403);
    request.status = status; request.updatedAt = now();
    const subscription = [...this.subscriptions.values()].find((item) => item.requestId === request.id);
    if (status === 'Active' && !subscription) {
      const subscriptionId = id('subscription');
      this.subscriptions.set(subscriptionId, { id: subscriptionId, requestId: request.id, consumerId: request.consumerId, providerId: request.providerId, planName: request.planName, status: 'Active', startedAt: now() });
    }
    if ((status === 'Completed' || status === 'Cancelled') && subscription) subscription.status = 'Ended';
    await this.addAudit(actor, 'request.status_changed', `${request.id} → ${status}`);
    return clone(this.withProviderPrerequisites(request));
  }
  private canAccessRequest(request: ConnectionRequest, actor: User): boolean {
    if (actor.role === 'consumer') return request.consumerId === actor.id;
    if (actor.role === 'provider') {
      return request.providerId === actor.providerId || Boolean(actor.providerIds?.includes(request.providerId));
    }
    return false;
  }
  async listRequestMessages(requestId: string, actor: User): Promise<RequestMessage[]> {
    const request = this.requests.get(requestId);
    if (!request) throw new DomainError('Request not found.', 404);
    if (!this.canAccessRequest(request, actor)) throw new DomainError('You cannot access this request conversation.', 403);
    return clone(this.requestMessages.get(requestId) ?? []);
  }
  async sendRequestMessage(input: { requestId: string; actor: User; body: string }): Promise<RequestMessage> {
    const request = this.requests.get(input.requestId);
    if (!request) throw new DomainError('Request not found.', 404);
    if (!this.canAccessRequest(request, input.actor)) throw new DomainError('You cannot access this request conversation.', 403);
    if (['Rejected', 'Completed', 'Cancelled'].includes(request.status)) throw new DomainError('This request conversation is closed.', 409);
    const message: RequestMessage = {
      id: id('message'), requestId: request.id, senderId: input.actor.id, senderName: input.actor.name,
      body: input.body.trim(), createdAt: now(),
    };
    this.requestMessages.set(request.id, [...(this.requestMessages.get(request.id) ?? []), message]);
    return clone(message);
  }
  async listSubscriptions(user: User): Promise<Subscription[]> {
    let result = [...this.subscriptions.values()];
    if (user.role === 'consumer') result = result.filter((item) => item.consumerId === user.id);
    if (user.role === 'provider') result = result.filter((item) => item.providerId === user.providerId);
    return clone(result);
  }
  async updateSubscription(subscriptionId: string, status: Subscription['status'], actor: User): Promise<Subscription> {
    const subscription = [...this.subscriptions.values()].find((item) => item.id === subscriptionId);
    if (!subscription) throw new DomainError('Subscription not found.', 404);
    if (actor.role === 'consumer') {
      if (subscription.consumerId !== actor.id) throw new DomainError('You cannot manage this subscription.', 403);
      if (status !== 'Ended') throw new DomainError('Consumers can end their own subscriptions.', 403);
      const request = this.requests.get(subscription.requestId);
      if (request && ['Accepted', 'Active'].includes(request.status)) { request.status = 'Cancelled'; request.updatedAt = now(); }
    } else {
      if (actor.role === 'provider' && subscription.providerId !== actor.providerId) throw new DomainError('You cannot manage this subscription.', 403);
      if (!['provider', 'admin'].includes(actor.role)) throw new DomainError('Only consumers, providers or administrators can manage subscriptions.', 403);
    }
    subscription.status = status;
    await this.addAudit(actor, 'subscription.status_changed', `${subscription.id} → ${status}`);
    return clone(subscription);
  }
  async listPayments(user: User): Promise<Payment[]> {
    let result = [...this.payments.values()];
    if (user.role === 'consumer') result = result.filter((item) => item.consumerId === user.id);
    if (user.role === 'provider') result = result.filter((item) => item.providerId === user.providerId);
    return clone(result.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((payment) => ({
      ...payment,
      providerName: this.providers.get(payment.providerId)?.name ?? payment.providerName,
      providerCategory: this.providers.get(payment.providerId)?.category,
      providerVerification: this.providers.get(payment.providerId)?.verification,
      providerTestnetDemo: this.providers.get(payment.providerId) ? isTestnetDemoProviderRecord(this.providers.get(payment.providerId)!) : undefined,
      providerServiceAreas: this.providers.get(payment.providerId)?.serviceAreas.map((area) => ({ state: area.state, cities: [...area.cities] })),
      paymentType: payment.paymentType ?? (payment.requestId ? 'request' : 'direct'),
      soroban: this.sorobanRecords.get(payment.id) ? clone(this.sorobanRecords.get(payment.id)!) : undefined,
    })));
  }
  async findPaymentByStellarTxHash(txHash: string): Promise<Payment | undefined> {
    const payment = [...this.payments.values()].find((item) => item.stellarTxHash === txHash);
    return payment ? this.findPaymentById(payment.id) : undefined;
  }
  async findPaymentBySorobanReference(reference: string): Promise<Payment | undefined> {
    const entry = [...this.sorobanRecords.entries()].find(([, item]) => item.reference === reference);
    return entry ? this.findPaymentById(entry[0]) : undefined;
  }
  async findPaymentBySorobanInvocationHash(invocationHash: string): Promise<Payment | undefined> {
    const invocation = [...this.sorobanInvocations.values()].find((item) => item.invocationHash === invocationHash);
    return invocation ? this.findPaymentById(invocation.paymentId) : undefined;
  }
  async findPaymentBySorobanPaymentTxHash(paymentTxHash: string): Promise<Payment | undefined> {
    const payment = [...this.payments.values()].find((item) => this.sorobanRecords.get(item.id)?.paymentTxHash === paymentTxHash
      || [...this.sorobanInvocations.values()].some((invocation) => invocation.paymentId === item.id && invocation.paymentTxHash === paymentTxHash));
    return payment ? this.findPaymentById(payment.id) : undefined;
  }
  private async findPaymentById(paymentId: string): Promise<Payment | undefined> {
    const payment = this.payments.get(paymentId);
    if (!payment) return undefined;
    return clone({
      ...payment,
      providerName: this.providers.get(payment.providerId)?.name ?? payment.providerName,
      providerCategory: this.providers.get(payment.providerId)?.category,
      providerVerification: this.providers.get(payment.providerId)?.verification,
      providerTestnetDemo: this.providers.get(payment.providerId) ? isTestnetDemoProviderRecord(this.providers.get(payment.providerId)!) : undefined,
      providerServiceAreas: this.providers.get(payment.providerId)?.serviceAreas.map((area) => ({ state: area.state, cities: [...area.cities] })),
      paymentType: payment.paymentType ?? (payment.requestId ? 'request' : 'direct'),
      soroban: this.sorobanRecords.get(paymentId) ? clone(this.sorobanRecords.get(paymentId)!) : undefined,
    });
  }
  async findSorobanInvocation(paymentId: string, invocationHash: string): Promise<SorobanInvocation | undefined> {
    const invocation = this.sorobanInvocations.get(invocationHash);
    return invocation?.paymentId === paymentId ? clone(invocation) : undefined;
  }
  async listSorobanInvocations(paymentId: string): Promise<SorobanInvocation[]> {
    return clone([...this.sorobanInvocations.values()].filter((item) => item.paymentId === paymentId).sort((a, b) => a.createdAt.localeCompare(b.createdAt)));
  }
  async saveSorobanInvocation(input: {
    paymentId: string; reference: string; contractId: string; invocationHash: string;
    paymentTxHash?: string; operator: string; signedXdr?: string; networkPassphrase?: string; requestedStatus?: SorobanPaymentStatus; status?: SorobanPaymentStatus;
    ledger?: number; error?: string;
  }): Promise<SorobanInvocation> {
    if (!this.payments.has(input.paymentId)) throw new DomainError('Payment not found.', 404);
    const reference = validateSorobanReference(input.reference);
    const invocationHash = validSorobanHash(input.invocationHash, 'invocation hash');
    const paymentTxHash = optionalSorobanHash(input.paymentTxHash, 'payment hash');
    if (this.sorobanInvocations.has(invocationHash)) throw new DomainError('This Soroban invocation hash is already recorded.', 409);
    const otherInvocation = [...this.sorobanInvocations.values()].find((item) => item.reference === reference && item.paymentId !== input.paymentId);
    if (otherInvocation) throw new DomainError(`This Soroban reference is already attached to payment ${otherInvocation.paymentId}.`, 409);
    const otherReference = [...this.sorobanRecords.entries()].find(([paymentId, item]) => item.reference === reference && paymentId !== input.paymentId);
    if (otherReference) throw new DomainError(`This Soroban reference is already attached to payment ${otherReference[0]}.`, 409);
    if (paymentTxHash) {
      const otherPayment = await this.findPaymentBySorobanPaymentTxHash(paymentTxHash);
      if (otherPayment && otherPayment.id !== input.paymentId) throw new DomainError(`This payment transaction is already attached to payment ${otherPayment.id}.`, 409);
    }
    const invocation: SorobanInvocation = {
      id: id('soroban-invocation'), paymentId: input.paymentId, reference, contractId: input.contractId,
      invocationHash, paymentTxHash, operator: input.operator, signedXdr: input.signedXdr,
      networkPassphrase: input.networkPassphrase, requestedStatus: input.requestedStatus, status: input.status ?? 'Pending', ledger: input.ledger, error: input.error, createdAt: now(),
    };
    this.sorobanInvocations.set(invocationHash, invocation);
    return clone(invocation);
  }
  async updateSorobanInvocation(invocationHash: string, input: { status: SorobanPaymentStatus; ledger?: number; error?: string }): Promise<SorobanInvocation> {
    const invocation = this.sorobanInvocations.get(validSorobanHash(invocationHash, 'invocation hash'));
    if (!invocation) throw new DomainError('Soroban invocation not found.', 404);
    assertSorobanInvocationTransition(invocation.status, input.status);
    invocation.status = input.status; invocation.ledger = input.ledger; invocation.error = input.error;
    return clone(invocation);
  }
  async updateSorobanPayment(paymentId: string, input: {
    reference: string; contractId: string; paymentTxHash?: string; invocationHash?: string;
    status: SorobanPaymentStatus; ledger?: number; error?: string;
    expectedStatus?: SorobanPaymentStatus; expectedInvocationHash?: string | null;
  }): Promise<SorobanRecord> {
    if (!this.payments.has(paymentId)) throw new DomainError('Payment not found.', 404);
    const current = this.sorobanRecords.get(paymentId);
    if (current && input.expectedStatus !== undefined && current.status !== input.expectedStatus) {
      throw new DomainError('The Soroban reference changed while it was being processed. Reconcile before retrying.', 409);
    }
    if (current && input.expectedInvocationHash !== undefined && current.invocationHash !== (input.expectedInvocationHash ?? undefined)) {
      throw new DomainError('The latest Soroban invocation changed while it was being processed.', 409);
    }
    if (current) {
      if (current.reference !== input.reference || current.contractId !== input.contractId) throw new DomainError('The Soroban reference or contract is immutable.', 409);
      if (current.paymentTxHash && input.paymentTxHash && current.paymentTxHash !== input.paymentTxHash) throw new DomainError('The Horizon payment hash attached to a Soroban reference is immutable.', 409);
      assertSorobanTransition(current.status, input.status, current.invocationHash === input.invocationHash);
    }
    const reference = validateSorobanReference(input.reference);
    const otherReference = [...this.sorobanRecords.entries()].find(([otherPaymentId, item]) => otherPaymentId !== paymentId && item.reference === reference);
    if (otherReference) throw new DomainError(`This Soroban reference is already attached to payment ${otherReference[0]}.`, 409);
    const paymentTxHash = optionalSorobanHash(input.paymentTxHash, 'payment hash');
    if (paymentTxHash) {
      const otherPayment = await this.findPaymentBySorobanPaymentTxHash(paymentTxHash);
      if (otherPayment && otherPayment.id !== paymentId) throw new DomainError(`This payment transaction is already attached to payment ${otherPayment.id}.`, 409);
    }
    const invocationHash = optionalSorobanHash(input.invocationHash, 'invocation hash');
    if (invocationHash) {
      const invocation = this.sorobanInvocations.get(invocationHash);
      if (!invocation || invocation.paymentId !== paymentId) throw new DomainError('The latest Soroban invocation does not belong to this payment.', 409);
      const otherInvocation = [...this.sorobanInvocations.values()].find((item) => item.invocationHash === invocationHash && item.paymentId !== paymentId);
      if (otherInvocation) throw new DomainError('This Soroban invocation is already attached to another payment.', 409);
    }
    const record: SorobanRecord = {
      reference, contractId: input.contractId, paymentTxHash: paymentTxHash ?? current?.paymentTxHash,
      invocationHash: invocationHash ?? current?.invocationHash, status: input.status,
      ledger: input.ledger ?? current?.ledger, error: input.error ?? current?.error,
      createdAt: current?.createdAt ?? now(), updatedAt: now(),
    };
    this.sorobanRecords.set(paymentId, record);
    return clone(record);
  }
  private async payableRequest(consumer: User, requestId: string, requireWallet = true) {
    if (consumer.role !== 'consumer') throw new DomainError('Only consumers can create payment records.', 403);
    const request = this.requests.get(requestId);
    if (!request || request.consumerId !== consumer.id) throw new DomainError('Request not found.', 404);
    if (!['Accepted', 'Active'].includes(request.status)) throw new DomainError('A request must be accepted before payment.', 409);
    const provider = this.providers.get(request.providerId);
    const plan = provider?.plans.find((item) => item.id === request.planId);
    if (!provider || !plan) throw new DomainError('Provider or plan not found.', 404);
    if (requireWallet) assertProviderPaymentEligibility(provider, false, true);
    else if (!provider.available || provider.verification !== 'Verified (platform)') {
      throw new DomainError('This provider is not onboarded and verified for payments.', 409);
    }
    assertConfirmedPlanPrice(plan);
    return { request, provider, plan };
  }
  async createDemoPayment(input: { consumer: User; requestId: string }): Promise<Payment> {
    const { request, provider, plan } = await this.payableRequest(input.consumer, input.requestId, false);
    const payment: Payment = { id: id('payment'), requestId: request.id, planId: plan.id, planName: plan.name, paymentType: 'request', providerName: provider.name, consumerId: request.consumerId, providerId: request.providerId, amountNGN: plan.priceNGN, asset: 'DEMO-NGN', amountAsset: `${plan.priceNGN} DEMO-NGN`, status: 'Demo recorded', network: 'demo', demo: true, createdAt: now(), updatedAt: now() };
    this.payments.set(payment.id, payment);
    await this.addAudit(input.consumer, 'payment.demo_recorded', `${payment.id}; no blockchain transaction`);
    return clone(payment);
  }
  async createStellarQuote(input: { consumer: User; requestId?: string; providerId?: string; planId?: string; source: string }): Promise<PaymentQuote> {
    if (input.consumer.role !== 'consumer') throw new DomainError('Only consumers can create payment quotes.', 403);
    if (!isValidStellarAddress(input.source)) throw new DomainError('Consumer source is not a valid Stellar public address.', 400);
    let quote: PaymentQuote;
    if (input.requestId) {
      const { request, provider, plan } = await this.payableRequest(input.consumer, input.requestId);
      const converted = convertNgNToXlm(plan.priceNGN);
      quote = {
        ...converted, requestId: request.id, paymentType: 'request', planId: plan.id, planName: plan.name,
        consumerId: input.consumer.id, consumerProfileId: request.consumerId,
        providerId: request.providerId, source: input.source, destination: providerTestnetDestination(provider),
        amountNGN: plan.priceNGN,
        networkFee: formatStellarUnits(DEFAULT_NETWORK_FEE_STROOPS), networkFeeStroops: DEFAULT_NETWORK_FEE_STROOPS.toString(),
      };
    } else {
      if (!input.providerId || !input.planId) throw new DomainError('Direct quotations require a provider and selected plan.', 400);
      const provider = this.providers.get(input.providerId);
      if (!provider) throw new DomainError('Provider not found.', 404);
      assertProviderPaymentEligibility(provider, true, true);
      const plan = provider.plans.find((item) => item.id === input.planId);
      if (!plan || !provider.services.some((service) => service.available && service.plans.some((item) => item.id === plan.id))) {
        throw new DomainError('The selected plan is not available.', 404);
      }
      assertConfirmedPlanPrice(plan);
      const consumer = [...this.users.values()].find((item) => item.id === input.consumer.id && item.role === 'consumer');
      if (!consumer) throw new DomainError('Consumer profile not found.', 404);
      const converted = convertNgNToXlm(plan.priceNGN);
      quote = {
        ...converted, requestId: undefined, paymentType: 'direct', planId: plan.id, planName: plan.name,
        consumerId: input.consumer.id, consumerProfileId: consumer.id,
        providerId: provider.id, source: input.source, destination: providerTestnetDestination(provider),
        amountNGN: plan.priceNGN,
        networkFee: formatStellarUnits(DEFAULT_NETWORK_FEE_STROOPS), networkFeeStroops: DEFAULT_NETWORK_FEE_STROOPS.toString(),
      };
    }
    this.quotes.set(quote.quoteId, quote);
    return clone(quote);
  }
  async findStellarQuote(quoteId: string): Promise<PaymentQuote | undefined> {
    const quote = this.quotes.get(quoteId);
    return quote ? clone(quote) : undefined;
  }
  async createStellarPayment(input: { consumer: User; requestId: string; source: string; amountAsset: string; quote?: PaymentQuote }): Promise<Payment> {
    const { request, provider, plan } = await this.payableRequest(input.consumer, input.requestId);
    const quote = input.quote ? await this.findStellarQuote(input.quote.quoteId) : await this.createStellarQuote(input);
    if (!quote) throw new DomainError('The original quotation could not be found. Prepare a new quote.', 409);
    assertQuoteNotExpired(quote);
    if (quote.paymentType === 'direct' || quote.requestId !== request.id || quote.planId !== plan.id || quote.planName !== plan.name || quote.providerId !== provider.id
      || quote.consumerId !== input.consumer.id || quote.consumerProfileId !== request.consumerId || quote.source !== input.source
      || quote.destination !== providerTestnetDestination(provider) || quote.amountNGN !== plan.priceNGN) {
      throw new DomainError('The quote does not match the selected request, plan, consumer, or provider destination.', 409);
    }
    if ([...this.payments.values()].some((item) => item.stellarQuoteId === quote.quoteId)) {
      throw new DomainError('This quote has already been used to prepare a payment.', 409);
    }
    const paymentId = `pay-${randomUUID().replaceAll('-', '').slice(0, 20)}`;
    // The legacy amountAsset argument is intentionally not used here. The
    // server-issued quote is the only source of a request-linked XLM amount.
    const payment: Payment = {
      id: paymentId, requestId: request.id, planId: plan.id, planName: plan.name, paymentType: 'request',
      providerName: provider.name, consumerId: request.consumerId, providerId: request.providerId,
      amountNGN: plan.priceNGN, asset: 'XLM', amountAsset: quote.amountXlm,
      status: 'Pending', network: 'testnet', demo: false,
      stellarSource: input.source, stellarDestination: quote.destination, stellarMemo: `PC-${paymentId}`,
      stellarQuoteId: quote.quoteId, stellarQuoteCreatedAt: quote.createdAt, stellarQuoteExpiresAt: quote.expiresAt,
      stellarNgNPerXlm: quote.ngnPerXlm, stellarQuotedXlm: quote.amountXlm,
      stellarNetworkFee: quote.networkFee, stellarNetworkFeeStroops: quote.networkFeeStroops,
      createdAt: now(), updatedAt: now(),
    };
    this.payments.set(payment.id, payment);
    this.quotes.set(quote.quoteId, quote);
    return clone(payment);
  }
  async createDirectStellarPayment(input: { consumer: User; providerId: string; source: string; amountAsset?: string; planId?: string; quote?: PaymentQuote }): Promise<Payment> {
    if (input.consumer.role !== 'consumer') throw new DomainError('Only consumers can create direct payments.', 403);
    if (!input.quote) {
      const provider = this.providers.get(input.providerId);
      if (!provider) throw new DomainError('Provider not found.', 404);
      if (!isValidStellarAddress(input.source)) throw new DomainError('Consumer source is not a valid Stellar public address.', 400);
      const amount = normalizeStellarAmount(input.amountAsset ?? '');
      const paymentId = `pay-${randomUUID().replaceAll('-', '').slice(0, 20)}`;
      const payment: Payment = {
        id: paymentId, paymentType: 'direct', providerName: provider.name, providerCategory: provider.category,
        providerVerification: provider.verification, providerTestnetDemo: isTestnetDemoProviderRecord(provider),
        providerServiceAreas: provider.serviceAreas.map((area) => ({ state: area.state, cities: [...area.cities] })),
        consumerId: input.consumer.id, providerId: provider.id, amountNGN: null, asset: 'XLM', amountAsset: amount,
        status: 'Pending', network: 'testnet', demo: false, stellarSource: input.source,
        stellarDestination: providerTestnetDestination(provider), stellarMemo: `PC-${paymentId}`,
        createdAt: now(), updatedAt: now(),
      };
      this.payments.set(payment.id, payment);
      return clone(payment);
    }
    const quote = await this.findStellarQuote(input.quote.quoteId);
    if (!quote) throw new DomainError('The original quotation could not be found. Prepare a new quote.', 409);
    assertQuoteNotExpired(quote);
    if (quote.paymentType !== 'direct' || quote.requestId) {
      throw new DomainError('A direct payment requires a direct plan quotation without a connection request.', 409);
    }
    const provider = this.providers.get(input.providerId);
    if (!provider) throw new DomainError('Provider not found.', 404);
    assertProviderPaymentEligibility(provider, true, true);
    const plan = provider.plans.find((item) => item.id === (input.planId ?? quote.planId));
    if (!plan || plan.id !== quote.planId || !provider.services.some((service) => service.available && service.plans.some((item) => item.id === plan.id))) {
      throw new DomainError('The selected plan is not available.', 404);
    }
    assertConfirmedPlanPrice(plan);
    if (!isValidStellarAddress(input.source)) throw new DomainError('Consumer source is not a valid Stellar public address.', 400);
    if (quote.consumerId !== input.consumer.id || quote.consumerProfileId !== input.consumer.id || quote.source !== input.source || quote.providerId !== provider.id
      || quote.destination !== providerTestnetDestination(provider) || quote.planName !== plan.name || quote.amountNGN !== plan.priceNGN) {
      throw new DomainError('The quote does not match the selected plan, consumer, source, or provider destination.', 409);
    }
    if ([...this.payments.values()].some((item) => item.stellarQuoteId === quote.quoteId)) {
      throw new DomainError('This quote has already been used to prepare a payment.', 409);
    }
    if (input.amountAsset && normalizeStellarAmount(input.amountAsset) !== normalizeStellarAmount(quote.amountXlm)) {
      throw new DomainError('The XLM amount does not match the backend quotation.', 409);
    }
    const paymentId = `pay-${randomUUID().replaceAll('-', '').slice(0, 20)}`;
    const payment: Payment = {
      id: paymentId, requestId: undefined, planId: plan.id, planName: plan.name, paymentType: 'direct', providerName: provider.name,
      providerCategory: provider.category, providerVerification: provider.verification,
      providerTestnetDemo: isTestnetDemoProviderRecord(provider),
      providerServiceAreas: provider.serviceAreas.map((area) => ({ state: area.state, cities: [...area.cities] })),
      consumerId: input.consumer.id, providerId: provider.id, amountNGN: plan.priceNGN,
      asset: 'XLM', amountAsset: quote.amountXlm, status: 'Pending', network: 'testnet', demo: false,
      stellarSource: input.source, stellarDestination: quote.destination,
      stellarMemo: `PC-${paymentId}`,
      stellarQuoteId: quote.quoteId, stellarQuoteCreatedAt: quote.createdAt, stellarQuoteExpiresAt: quote.expiresAt,
      stellarNgNPerXlm: quote.ngnPerXlm, stellarQuotedXlm: quote.amountXlm,
      stellarNetworkFee: quote.networkFee, stellarNetworkFeeStroops: quote.networkFeeStroops,
      createdAt: now(), updatedAt: now(),
    };
    this.payments.set(payment.id, payment);
    this.quotes.set(quote.quoteId, quote);
    return clone(payment);
  }
  async updatePayment(paymentId: string, input: PaymentUpdate): Promise<Payment> {
    const payment = this.payments.get(paymentId);
    if (!payment) throw new DomainError('Payment not found.', 404);
    if (input.expectedStatus !== undefined && payment.status !== input.expectedStatus) {
      throw new DomainError('This payment changed while it was being processed. Reload and reconcile it before retrying.', 409);
    }
    const expectedHash = input.expectedTxHash === null ? undefined : input.expectedTxHash;
    if (input.expectedTxHash !== undefined && payment.stellarTxHash !== expectedHash) {
      throw new DomainError('This payment transaction hash changed while it was being processed.', 409);
    }
    const terminal = ['Verified', 'Failed', 'Refunded'].includes(payment.status);
    if (terminal && input.status !== payment.status) {
      throw new DomainError(`A ${payment.status} payment cannot be changed. Create a new payment if a new attempt is required.`, 409);
    }
    const nextHash = input.stellarTxHash ?? payment.stellarTxHash;
    if (!canTransitionPayment(payment.status, input.status)) {
      throw new DomainError(`Cannot change payment from ${payment.status} to ${input.status}.`, 409);
    }
    if (paymentRequiresTransactionHash(input.status) && !nextHash) {
      throw new DomainError(`A ${input.status} payment requires a backend-recorded transaction hash.`, 409);
    }
    if (input.stellarTxHash !== undefined) {
      if (payment.stellarTxHash && payment.stellarTxHash !== input.stellarTxHash) {
        throw new DomainError('A payment transaction hash is immutable.', 409);
      }
      const other = [...this.payments.values()].find((item) => item.id !== paymentId && item.stellarTxHash === input.stellarTxHash);
      if (other) throw new DomainError(`This transaction is already attached to payment ${other.id}.`, 409);
      payment.stellarTxHash = input.stellarTxHash;
    }
    if (input.stellarPreparedHash !== undefined) {
      if (payment.stellarPreparedHash && payment.stellarPreparedHash !== input.stellarPreparedHash
        && !(payment.status === 'Pending' && !payment.stellarTxHash)) {
        throw new DomainError('Prepare the payment again instead of replacing its transaction hash.', 409);
      }
      const other = [...this.payments.values()].find((item) => item.id !== paymentId && item.stellarPreparedHash === input.stellarPreparedHash);
      if (other) throw new DomainError('This prepared transaction is already attached to another payment.', 409);
      payment.stellarPreparedHash = input.stellarPreparedHash;
    }
    if (input.stellarActualXlm !== undefined) {
      const actual = normalizeStellarAmount(input.stellarActualXlm);
      if (payment.stellarQuotedXlm && actual !== normalizeStellarAmount(payment.stellarQuotedXlm)) {
        throw new DomainError('The submitted XLM amount cannot differ from the quotation.', 409);
      }
      if (payment.stellarActualXlm && payment.stellarActualXlm !== actual) {
        throw new DomainError('The actual submitted XLM amount is immutable.', 409);
      }
      payment.stellarActualXlm = actual;
    }
    if (input.stellarNetworkFeeStroops !== undefined) {
      if (!/^\d+$/.test(input.stellarNetworkFeeStroops)) throw new DomainError('The network fee must be integer stroops.', 400);
      const fee = formatStellarUnits(input.stellarNetworkFeeStroops);
      if (payment.stellarNetworkFeeStroops && payment.stellarNetworkFeeStroops !== input.stellarNetworkFeeStroops
        && !(payment.status === 'Pending' && !payment.stellarTxHash)) {
        throw new DomainError('The prepared network fee is immutable.', 409);
      }
      if (input.stellarNetworkFee !== undefined && input.stellarNetworkFee !== fee) {
        throw new DomainError('The network fee XLM and stroop values do not match.', 400);
      }
      payment.stellarNetworkFeeStroops = input.stellarNetworkFeeStroops;
      payment.stellarNetworkFee = fee;
    }
    if (input.ledger !== undefined) payment.ledger = input.ledger;
    payment.status = input.status;
    payment.updatedAt = now();
    await this.addAudit(undefined, 'payment.status_changed', `${payment.id} → ${input.status}${input.stellarTxHash ? ` ${input.stellarTxHash}` : ''}`);
    return (await this.findPaymentById(paymentId))!;
  }
  async listReviews(providerId: string): Promise<Review[]> { return clone(this.reviews.filter((review) => review.providerId === providerId)); }
  async createReview(input: { consumer: User; providerId: string; rating: number; comment: string }): Promise<Review> {
    if (input.consumer.role !== 'consumer') throw new DomainError('Only consumers can review providers.', 403);
    const provider = this.providers.get(input.providerId);
    if (!provider) throw new DomainError('Provider not found.', 404);
    if (!provider.available || provider.verification !== 'Verified (platform)') {
      throw new DomainError('Reviews are unavailable until the provider completes onboarding and platform verification.', 409);
    }
    const review: Review = { id: id('review'), providerId: input.providerId, author: input.consumer.name, rating: input.rating, comment: input.comment, createdAt: now(), demo: provider.demo };
    this.reviews.push(review);
    const ratings = this.reviews.filter((item) => item.providerId === input.providerId);
    provider.reviewCount = ratings.length; provider.rating = Math.round((ratings.reduce((sum, item) => sum + item.rating, 0) / ratings.length) * 10) / 10;
    return clone(review);
  }
  async listComplaints(user: User): Promise<Complaint[]> {
    if (user.role === 'admin') return clone(this.complaints);
    const provider = user.providerId ? this.providers.get(user.providerId) : undefined;
    return clone(this.complaints.filter((item) => item.reporter === user.email || item.target === user.email || item.target === provider?.name));
  }
  async createComplaint(input: { reporter: string; target: string; category: string; details: string }): Promise<Complaint> {
    const complaint: Complaint = { id: id('complaint'), ...clone(input), status: 'Open', createdAt: now() };
    this.complaints.push(complaint); return clone(complaint);
  }
  async updateComplaint(complaintId: string, status: Complaint['status'], actor: User): Promise<Complaint> {
    if (actor.role !== 'admin') throw new DomainError('Only administrators can update complaints.', 403);
    const complaint = this.complaints.find((item) => item.id === complaintId);
    if (!complaint) throw new DomainError('Complaint not found.', 404);
    complaint.status = status;
    await this.addAudit(actor, 'complaint.updated', `${complaint.id} → ${status}`);
    return clone(complaint);
  }
  async listVerificationRecords(providerId?: string): Promise<VerificationRecord[]> { return clone(this.verificationRecords.filter((record) => !providerId || record.providerId === providerId)); }
  async submitProviderVerification(input: { providerId: string; documents: ProviderVerificationDocument[] }): Promise<VerificationRecord> {
    const provider = this.providers.get(input.providerId);
    if (!provider) throw new DomainError('Provider not found.', 404);
    provider.verification = 'Pending verification';
    const record: VerificationRecord = {
      id: id('verification'), providerId: provider.id, status: 'Pending verification',
      note: 'Provider documents submitted; awaiting platform review.', documents: clone(input.documents),
      demo: provider.demo, createdAt: now(),
    };
    this.verificationRecords.push(record);
    return clone(record);
  }
  async verifyProvider(input: { providerId: string; status: VerificationStatus; note: string; documents: unknown; reviewer: User }): Promise<Provider> {
    if (input.reviewer.role !== 'admin') throw new DomainError('Only administrators can verify providers.', 403);
    if (input.status === 'Verified (platform)' && (!Array.isArray(input.documents) || input.documents.length === 0)) throw new DomainError('Supporting document metadata is required for platform verification.', 400);
    const provider = this.providers.get(input.providerId);
    if (!provider) throw new DomainError('Provider not found.', 404);
    provider.verification = input.status;
    this.verificationRecords.push({ id: id('verification'), providerId: provider.id, status: input.status, note: input.note, documents: clone(input.documents), reviewer: input.reviewer.id, demo: provider.demo, createdAt: now() });
    await this.addAudit(input.reviewer, 'provider.verification_changed', `${provider.name} → ${input.status}`);
    return clone(provider);
  }
  async listAuditLogs(): Promise<AuditEntry[]> { return clone(this.audits.sort((a, b) => b.createdAt.localeCompare(a.createdAt))); }
  async addAudit(actor: User | undefined, action: string, detail: string): Promise<void> { this.audits.push({ id: id('audit'), actor: actor?.name ?? 'System', action, detail, createdAt: now() }); }
  async listUsers(role?: 'consumer' | 'provider' | 'admin'): Promise<User[]> { return clone([...this.users.values()].filter((user) => !role || user.role === role).map(publicUser)); }
}
