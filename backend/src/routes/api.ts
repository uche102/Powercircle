import express, { Router, type NextFunction, type Request, type Response } from 'express';
import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { NIGERIAN_LOCATIONS } from '../lib/demo-data.js';
import { DomainError } from '../lib/errors.js';
import { assertPrivateVerificationDocumentExists, downloadPrivateVerificationDocument, uploadPrivateVerificationDocument } from '../lib/provider-verification-storage.js';
import { checkLiveNetworks } from '../lib/live-network-health.js';
import { assertConfirmedPlanPrice, assertProviderPaymentEligibility, paymentEligibilitySummary } from '../lib/payment.js';
import { hashPassword, verifyPassword } from '../lib/passwords.js';
import {
  decodeAndValidateStellarPayment, isValidStellarAddress, prepareStellarPayment, reconcileStellarPayment,
  stellarConfig, stellarTransactionAmount, stellarTransactionFeeStroops, stellarTransactionHash, submitAndVerifyStellarPayment, providerTestnetDestination,
  prepareWalletOwnershipChallenge, verifyWalletOwnershipChallenge, type StellarPaymentOutcome,
} from '../lib/stellar.js';
import {
  assertQuoteMatchesPayment, assertQuoteNotExpired, assertQuotePaymentMatches,
  demonstrationNgNPerXlm, estimateNgnFromXlm, quotePayload,
} from '../lib/quotes.js';
import { formatStellarUnits, normalizeStellarAmount } from '../lib/xlm.js';
import { requireAuth, requireRole, signSession, type AuthRequest } from '../middleware/auth.js';
import type { Payment, PaymentQuote, PaymentUpdate, Provider, ProviderFilters, SorobanPaymentStatus, Store, User } from '../types.js';
import {
  prepareSorobanPaymentReference, reconcileSorobanPayment, sorobanConfigStatus,
  submitSorobanSignedInvocation, type PreparedSorobanPaymentReference, type SorobanOperationOutcome,
} from '../lib/soroban.js';
import { assertSorobanTransition, canTransitionSorobanStatus, sorobanReferenceForPayment } from '../lib/soroban-record.js';
import { combinePaymentVerification } from '../lib/reconciliation.js';
import {
  complaintSchema, complaintStatusSchema, subscriptionStatusSchema, locationSchema, loginSchema, planInputSchema,
  providerInputSchema, providerWalletSchema, registerSchema, requestSchema, reviewSchema, serviceInputSchema,
  sorobanRecordSchema, sorobanRetrySchema, stellarEstimateSchema, stellarPrepareSchema, stellarQuoteSchema, stellarSubmitSchema, statusSchema, verificationSchema,
  providerOwnerSetupSchema, consumerWalletChallengeSchema, consumerWalletProofSchema, requestMessageSchema,
  providerVerificationSubmissionSchema, providerVerificationUploadMetadataSchema, parse,
} from '../lib/validation.js';

const userOf = (req: Request) => (req as AuthRequest).user;
const selectedProviderId = (req: Request) => {
  const value = req.headers['x-provider-listing'];
  return typeof value === 'string' && value.length <= 160 ? value : undefined;
};
const explorerUrl = (txHash: string) => `https://stellar.expert/explorer/testnet/tx/${txHash}`;
const containsDemoProviders = (providers: Provider[]) => providers.some((provider) => provider.demo);
const providerPayload = (provider: Provider): Provider => {
  const summary = paymentEligibilitySummary(provider, true);
  const eligible = stellarConfig.enabled && summary.eligible;
  return {
    ...provider, contactPhone: undefined, paymentEligible: eligible,
    paymentEligibilityReason: !stellarConfig.enabled
      ? 'Configure Stellar Testnet and its canonical passphrase to enable demo payments.'
      : summary.reason,
  };
};
const providerOwnerPayload = (provider: Provider): Provider => ({ ...providerPayload(provider), contactPhone: provider.contactPhone });
const verificationDocumentExtensions = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png' } as const;
function hasSubmittedPrivateVerificationDocument(records: Awaited<ReturnType<Store['listVerificationRecords']>>, providerId: string) {
  return records.some((record) => Array.isArray(record.documents) && record.documents.some((document) => {
    if (!document || typeof document !== 'object' || !('id' in document) || typeof document.id !== 'string'
      || !('storagePath' in document) || typeof document.storagePath !== 'string'
      || !('contentType' in document) || typeof document.contentType !== 'string'
      || !('size' in document) || typeof document.size !== 'number' || document.size <= 0) return false;
    const extension = verificationDocumentExtensions[document.contentType as keyof typeof verificationDocumentExtensions];
    return Boolean(extension && document.storagePath === `${providerId}/${document.id}.${extension}`);
  }));
}
async function providerWithDocumentGatedVerification(store: Store, provider: Provider): Promise<Provider> {
  if (provider.demo || !['Pending verification', 'Verified (platform)'].includes(provider.verification)) return provider;
  let hasDocument = false;
  try {
    const records = await store.listVerificationRecords(provider.id);
    hasDocument = hasSubmittedPrivateVerificationDocument(records, provider.id);
  } catch {
    // Fail closed: missing/unavailable verification storage must never produce a Verified display.
  }
  if (hasDocument) return provider;
  return { ...provider, verification: 'Not verified' };
}
async function requestWithCurrentProviderVerification(store: Store, request: Awaited<ReturnType<Store['listRequests']>>[number]) {
  const provider = await store.getProvider(request.providerId);
  if (!provider) return request;
  const current = await providerWithDocumentGatedVerification(store, provider);
  return { ...request, providerVerification: current.verification };
}
async function paymentWithCurrentProviderVerification(store: Store, payment: Payment) {
  const provider = await store.getProvider(payment.providerId);
  if (!provider) return payment;
  const current = await providerWithDocumentGatedVerification(store, provider);
  return { ...payment, providerVerification: current.verification };
}
const verificationFileTypes = {
  'application/pdf': { extension: 'pdf', matches: (bytes: Buffer) => bytes.subarray(0, 5).toString('ascii') === '%PDF-' },
  'image/jpeg': { extension: 'jpg', matches: (bytes: Buffer) => bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff },
  'image/png': { extension: 'png', matches: (bytes: Buffer) => bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
} as const;

function stellarPayload(payment: Payment, outcome: StellarPaymentOutcome) {
  return {
    payment, txHash: outcome.txHash, verification: outcome.status, message: outcome.message,
    explorerUrl: outcome.status === 'Verification pending' ? undefined : explorerUrl(outcome.txHash),
  };
}
function sorobanPayload(payment: Payment, outcome: SorobanOperationOutcome) {
  return {
    payment, soroban: outcome, invocationHash: outcome.invocationHash, message: outcome.message,
    explorerUrl: outcome.status === 'Verification pending' ? undefined : explorerUrl(outcome.invocationHash),
  };
}

function withIndicativeNgnEstimates(payments: Payment[]): Payment[] {
  return payments.map((payment) => {
    if (payment.demo || payment.asset !== 'XLM' || payment.amountNGN !== null
      || payment.paymentType !== 'direct' || payment.planId || payment.stellarQuoteId) return payment;
    const savedRate = payment.stellarNgNPerXlm;
    const rate = savedRate ?? demonstrationNgNPerXlm();
    const amountXlm = payment.stellarActualXlm ?? payment.amountAsset;
    return {
      ...payment,
      stellarNgnEstimate: estimateNgnFromXlm(amountXlm, rate),
      stellarNgnEstimateRate: rate,
      stellarNgnEstimateRateBasis: savedRate ? 'saved demo rate' : 'current demo rate',
    };
  });
}

async function adminOverview(store: Store, admin: User) {
  const [storedProviders, users, storedRequests, subscriptions, storedPayments, complaints, audit, verificationRecords] = await Promise.all([
    store.listProviders(), store.listUsers(), store.listRequests(admin), store.listSubscriptions(admin), store.listPayments(admin), store.listComplaints(admin), store.listAuditLogs(), store.listVerificationRecords(),
  ]);
  const [providers, requests, payments] = await Promise.all([
    Promise.all(storedProviders.map((provider) => providerWithDocumentGatedVerification(store, provider))),
    Promise.all(storedRequests.map((request) => requestWithCurrentProviderVerification(store, request))),
    Promise.all(storedPayments.map((payment) => paymentWithCurrentProviderVerification(store, payment))),
  ]);
  return {
    providers, users, requests, subscriptions, payments, complaints, audit, verificationRecords,
    stats: {
      providers: providers.length,
      pendingVerification: providers.filter((provider) => provider.verification === 'Pending verification').length,
      verifiedProviders: providers.filter((provider) => provider.verification === 'Verified (platform)').length,
      openComplaints: complaints.filter((complaint) => complaint.status === 'Open').length,
      requests: requests.length,
      verifiedPayments: payments.filter((payment) => payment.status === 'Verified').length,
    },
  };
}

export interface ApiRouterOptions {
  paymentFlowsEnabled?: boolean;
  publicMarketplaceEnabled?: boolean;
  publicUserAccountsEnabled?: boolean;
}

export function createApiRouter(store: Store, options: ApiRouterOptions = {}): Router {
  const router = Router();
  const authRouter = Router();
  const paymentFlowsEnabled = options.paymentFlowsEnabled ?? process.env.PAYMENT_FLOWS_ENABLED === 'true';
  const publicMarketplaceEnabled = options.publicMarketplaceEnabled ?? process.env.PUBLIC_MARKETPLACE_ENABLED === 'true';
  const publicUserAccountsEnabled = options.publicUserAccountsEnabled ?? process.env.PUBLIC_USER_ACCOUNTS_ENABLED === 'true';
  const requirePaymentFlowsEnabled = (_req: Request, res: Response, next: NextFunction) => {
    if (!paymentFlowsEnabled) return res.status(503).json({ error: 'Payment flows are temporarily paused.' });
    next();
  };
  const requirePublicMarketplaceEnabled = (_req: Request, res: Response, next: NextFunction) => {
    if (!publicMarketplaceEnabled) return res.status(503).json({ error: 'Public provider discovery is temporarily paused.' });
    next();
  };
  const requirePublicUserAccountsEnabled = (_req: Request, res: Response, next: NextFunction) => {
    if (!publicUserAccountsEnabled) return res.status(503).json({ error: 'Public consumer and provider accounts are currently unavailable.' });
    next();
  };
  authRouter.use(requireAuth(store));
  const assertDirectDestinationCurrent = async (payment: Payment) => {
    if (payment.paymentType !== 'direct') return;
    const provider = await store.getProvider(payment.providerId);
    const expectedDestination = provider ? providerTestnetDestination(provider) : undefined;
    if (!provider || payment.stellarDestination !== expectedDestination) {
      throw new DomainError('The Testnet destination configured for this provider listing changed. Prepare a new payment.', 409);
    }
  };
  const assertQuoteContext = async (
    user: User,
    quote: PaymentQuote,
    requestId?: string,
    source?: string,
    providerId?: string,
    planId?: string,
  ) => {
    const direct = quote.paymentType === 'direct';
    if (quote.consumerId !== user.id || (source && quote.source !== source)
      || (direct && (quote.requestId || requestId || !providerId || !planId || quote.providerId !== providerId || quote.planId !== planId))
      || (!direct && (quote.paymentType === 'direct' || quote.requestId !== requestId))) {
      throw new DomainError('The quote does not belong to this consumer, request, plan, or wallet.', 409);
    }
    let request: Awaited<ReturnType<Store['listRequests']>>[number] | undefined;
    if (!direct) {
      request = (await store.listRequests(user)).find((item) => item.id === requestId);
      if (!request || !['Accepted', 'Active'].includes(request.status)
        || request.planId !== quote.planId || request.providerId !== quote.providerId) {
        throw new DomainError('The quote does not match an accepted/active request and its selected plan.', 409);
      }
    }
    const provider = await store.getProvider(quote.providerId);
    if (!provider) throw new DomainError('Provider not found.', 404);
    assertProviderPaymentEligibility(provider, direct, true);
    if (quote.destination !== providerTestnetDestination(provider)) {
      throw new DomainError('The provider Testnet destination changed or is invalid. Request a new quote.', 409);
    }
    const plan = provider.plans.find((item) => item.id === quote.planId);
    if (!plan || !provider.services.some((service) => service.available && service.plans.some((item) => item.id === plan.id))) {
      throw new DomainError('The selected plan is no longer available. Request a new quote.', 409);
    }
    assertConfirmedPlanPrice(plan);
    if (plan.priceNGN !== quote.amountNGN || plan.name !== quote.planName || (request && request.planName !== quote.planName)) {
      throw new DomainError('The selected plan or its price changed after quotation. Request a new quote.', 409);
    }
  };
  const hasLiveQuote = (payment: Payment) => {
    const expiry = Date.parse(payment.stellarQuoteExpiresAt ?? '');
    return Number.isFinite(expiry) && expiry > Date.now();
  };
  const assertPaymentQuote = async (
    user: User,
    payment: Payment,
    suppliedQuoteId?: string,
    enforceExpiry = true,
    checkCurrentContext = true,
  ): Promise<PaymentQuote | undefined> => {
    if (!payment.stellarQuoteId) throw new DomainError('This payment has no quote. Prepare a new quotation.', 409);
    const quote = await store.findStellarQuote(payment.stellarQuoteId);
    if (!quote) throw new DomainError('The original quote could not be found. Prepare a new quotation.', 409);
    assertQuoteMatchesPayment(payment, { quoteId: suppliedQuoteId ?? quote.quoteId, enforceExpiry });
    if (enforceExpiry) assertQuoteNotExpired(quote);
    assertQuotePaymentMatches(quote, payment);
    if (checkCurrentContext) {
      await assertQuoteContext(user, quote, payment.paymentType === 'direct' ? undefined : payment.requestId,
        payment.stellarSource, payment.paymentType === 'direct' ? payment.providerId : undefined,
        payment.paymentType === 'direct' ? payment.planId : undefined);
    } else if (quote.consumerId !== user.id) throw new DomainError('The quote does not belong to this consumer.', 409);
    return quote;
  };
  // Queue same-payment operations in this API process. In particular, a periodic
  // Horizon check racing a signing/submission should wait, then inspect the
  // latest stored hash/status instead of surfacing a confusing 409 to the user.
  // Database compare-and-set guards and unique hashes remain the second line of
  // defence across workers.
  const activePaymentOperations = new Map<string, Promise<void>>();
  async function withPaymentLock<T>(paymentId: string, operation: () => Promise<T>): Promise<T> {
    const previous = activePaymentOperations.get(paymentId);
    let release!: () => void;
    const current = new Promise<void>((resolve) => { release = resolve; });
    activePaymentOperations.set(paymentId, current);
    if (previous) await previous;
    try { return await operation(); }
    finally {
      release();
      if (activePaymentOperations.get(paymentId) === current) activePaymentOperations.delete(paymentId);
    }
  }

  async function ownedPayment(user: User, paymentId: string): Promise<Payment> {
    const payment = (await store.listPayments(user)).find((item) => item.id === paymentId);
    if (!payment) throw new DomainError('Payment not found.', 404);
    if (payment.demo) throw new DomainError('Demo payment records cannot be used for Soroban contract operations.', 400);
    if (payment.paymentType === 'direct') throw new DomainError('Soroban contract references require a request-linked payment.', 400);
    return payment;
  }
  async function reloadPayment(user: User, paymentId: string): Promise<Payment> {
    return (await store.listPayments(user)).find((item) => item.id === paymentId)!;
  }
  interface SorobanAttemptMetadata {
    reference: string; contractId: string; paymentTxHash?: string; invocationHash: string;
    source: string; signedXdr?: string; networkPassphrase?: string; requestedStatus: SorobanPaymentStatus;
  }
  async function savePreparedInvocation(payment: Payment, attempt: SorobanAttemptMetadata): Promise<void> {
    const existing = await store.findSorobanInvocation(payment.id, attempt.invocationHash);
    if (existing) return;
    await store.saveSorobanInvocation({
      paymentId: payment.id, reference: attempt.reference, contractId: attempt.contractId,
      invocationHash: attempt.invocationHash, paymentTxHash: attempt.paymentTxHash,
      operator: attempt.source, signedXdr: attempt.signedXdr, networkPassphrase: attempt.networkPassphrase, requestedStatus: attempt.requestedStatus, status: 'Pending',
    });
  }
  async function applySorobanOutcome(user: User, payment: Payment, attempt: SorobanAttemptMetadata, outcome: SorobanOperationOutcome): Promise<Payment> {
    if (outcome.invocationHash !== attempt.invocationHash) throw new DomainError('Soroban outcome hash does not match the prepared invocation.', 502);
    await savePreparedInvocation(payment, attempt);
    const invocationError = outcome.status === 'Failed' || outcome.status === 'Verification pending' ? outcome.message : '';
    await store.updateSorobanInvocation(attempt.invocationHash, { status: outcome.status, ledger: outcome.ledger, error: invocationError });
    const current = payment.soroban;
    let nextStatus = outcome.status;
    if (attempt.requestedStatus === 'Pending' && !attempt.paymentTxHash && nextStatus === 'Verification pending') nextStatus = 'Pending';
    // A failed newer invocation must not rewrite a terminal or conflicting
    // contract record. Its immutable history and the separate outcome remain.
    if (current && !canTransitionSorobanStatus(current.status, nextStatus, current.invocationHash === attempt.invocationHash)) return reloadPayment(user, payment.id);
    await store.updateSorobanPayment(payment.id, {
      reference: attempt.reference, contractId: attempt.contractId, paymentTxHash: attempt.paymentTxHash,
      invocationHash: attempt.invocationHash, status: nextStatus, ledger: outcome.ledger, error: invocationError,
      expectedStatus: current?.status, expectedInvocationHash: current?.invocationHash ?? null,
    });
    return reloadPayment(user, payment.id);
  }
  async function submitPreparedSorobanAttempt(user: User, payment: Payment, attempt: PreparedSorobanPaymentReference): Promise<{ payment: Payment; outcome: SorobanOperationOutcome }> {
    await savePreparedInvocation(payment, attempt);
    const outcome = await submitSorobanSignedInvocation({
      signedXdr: attempt.signedXdr, invocationHash: attempt.invocationHash, contractId: attempt.contractId,
      method: attempt.method, source: attempt.source, networkPassphrase: attempt.networkPassphrase,
      reference: attempt.reference, paymentTxHash: attempt.paymentTxHash,
    });
    return { payment: await applySorobanOutcome(user, payment, attempt, outcome), outcome };
  }

  router.get('/health', (_req, res) => res.json({ ok: true, mode: store.mode, demo: store.mode === 'demo', paymentFlowsEnabled, publicMarketplaceEnabled, publicUserAccountsEnabled, stellar: { network: stellarConfig.network, enabled: stellarConfig.enabled, horizonUrl: stellarConfig.horizonUrl }, soroban: sorobanConfigStatus() }));
  router.get('/health/live', asyncHandler(async (_req, res) => {
    const soroban = sorobanConfigStatus();
    const checks = await checkLiveNetworks({
      horizonUrl: stellarConfig.horizonUrl,
      networkPassphrase: stellarConfig.passphrase,
      sorobanRpcUrl: process.env.STELLAR_RPC_URL?.trim(),
      sorobanConfigured: soroban.configured,
      sorobanMissing: soroban.missing,
    });
    res.setHeader('Cache-Control', 'no-store');
    res.status(checks.ok ? 200 : 503).json(checks);
  }));
  router.get('/locations', (_req, res) => res.json({ locations: NIGERIAN_LOCATIONS }));
  router.get('/marketplace/stats', requirePublicMarketplaceEnabled, asyncHandler(async (_req, res) => {
    const providers = await store.listProviders();
    const displayProviders = await Promise.all(providers.map((provider) => providerWithDocumentGatedVerification(store, provider)));
    res.json({ providers: displayProviders.length, locations: new Set(displayProviders.flatMap((provider) => provider.serviceAreas.map((area) => area.state))).size, verified: displayProviders.filter((provider) => provider.verification === 'Verified (platform)').length, demo: store.mode === 'demo' || containsDemoProviders(displayProviders) });
  }));
  router.get('/providers', requirePublicMarketplaceEnabled, asyncHandler(async (req, res) => {
    const providers = await store.listProviders({
      state: typeof req.query.state === 'string' ? req.query.state : undefined,
      evidenceState: typeof req.query.evidenceState === 'string' ? req.query.evidenceState : undefined,
      city: typeof req.query.city === 'string' ? req.query.city : undefined,
      lga: typeof req.query.lga === 'string' ? req.query.lga : undefined,
      community: typeof req.query.community === 'string' ? req.query.community : undefined,
      projectStatus: req.query.projectStatus as ProviderFilters['projectStatus'],
      category: typeof req.query.category === 'string' ? req.query.category : undefined,
      availability: typeof req.query.availability === 'string' ? req.query.availability : undefined,
      customer: typeof req.query.customer === 'string' ? req.query.customer : undefined,
      billing: typeof req.query.billing === 'string' ? req.query.billing : undefined,
    });
    const displayProviders = await Promise.all(providers.map((provider) => providerWithDocumentGatedVerification(store, provider)));
    const payload = displayProviders.map(providerPayload);
    res.json({ providers: payload, demo: store.mode === 'demo' || containsDemoProviders(payload) });
  }));
  router.get('/providers/:id', requirePublicMarketplaceEnabled, asyncHandler(async (req, res) => {
    const provider = await store.getProvider(req.params.id);
    if (!provider) throw new DomainError('Provider not found.', 404);
    const [displayProvider, reviews] = await Promise.all([providerWithDocumentGatedVerification(store, provider), store.listReviews(provider.id)]);
    res.json({ provider: providerPayload(displayProvider), reviews, demo: store.mode === 'demo' || provider.demo });
  }));

  router.post('/auth/provider-owner/setup', requirePublicUserAccountsEnabled, asyncHandler(async (req, res) => {
    if (store.mode !== 'postgres') throw new DomainError('Shared provider-owner setup is available only in PostgreSQL mode.', 503);
    const input = parse(providerOwnerSetupSchema, req.body);
    const expected = process.env.PROVIDER_OWNER_SETUP_TOKEN ?? '';
    const supplied = input.setupToken;
    if (expected.length < 32 || Buffer.byteLength(expected) !== Buffer.byteLength(supplied)
      || !timingSafeEqual(Buffer.from(expected), Buffer.from(supplied))) {
      throw new DomainError('Provider-owner setup token is invalid or not configured.', 403);
    }
    const passwordHash = await hashPassword(input.password);
    const user = await store.createProviderOwner({ name: input.name, passwordHash });
    res.status(201).json({ user, token: signSession(user) });
  }));
  // The API endpoint accepts POSTs, but a person who opens it in a browser
  // should land on the actual public registration page, not a JSON/middleware error.
  router.get('/auth/register', (_req, res) => {
    if (!publicUserAccountsEnabled) return res.redirect(302, 'https://powercircle.vercel.app/energy-planner');
    const configuredOrigin = process.env.CORS_ORIGIN?.split(',').map((value) => value.trim()).find(Boolean);
    let registrationUrl = 'https://powercircle.vercel.app/register';
    if (configuredOrigin) {
      try {
        const origin = new URL(configuredOrigin);
        if (origin.protocol === 'https:' || origin.protocol === 'http:') {
          origin.pathname = '/register'; origin.search = ''; origin.hash = '';
          registrationUrl = origin.toString();
        }
      } catch { /* Keep the known public web signup as a safe fallback. */ }
    }
    res.redirect(302, registrationUrl);
  });
  router.post('/auth/register', requirePublicUserAccountsEnabled, asyncHandler(async (req, res) => {
    const input = parse(registerSchema, req.body);
    if (input.email.trim().toLowerCase() === 'nwakoruche192@gmail.com') {
      throw new DomainError('Use the protected shared provider-owner setup flow for this account.', 409);
    }
    const passwordHash = await hashPassword(input.password);
    const user = await store.createUser({ name: input.name, email: input.email, passwordHash, role: input.role, state: input.state, city: input.city, provider: input.provider });
    res.status(201).json({ user, token: signSession(user) });
  }));
  router.post('/auth/login', asyncHandler(async (req, res) => {
    const input = parse(loginSchema, req.body);
    const user = await store.findUserByEmail(input.email);
    if (!user || !await verifyPassword(input.password, user.passwordHash)) throw new DomainError('Email or password is incorrect.', 401);
    if (!publicUserAccountsEnabled && user.role !== 'admin') throw new DomainError('Consumer and provider sign-in is currently unavailable.', 403);
    const { passwordHash: _passwordHash, ...safeUser } = user;
    res.json({ user: safeUser, token: signSession(safeUser) });
  }));
  router.post('/auth/demo/:role', requirePublicUserAccountsEnabled, asyncHandler(async (req, res) => {
    if (store.mode !== 'demo') throw new DomainError('Demo sign-in is only available in demo mode.', 404);
    const role = req.params.role;
    if (!['consumer', 'provider'].includes(role)) throw new DomainError('Unknown demo role.', 400);
    const email = role === 'provider' ? 'greengrid@demo.powercircle' : `${role}@demo.powercircle`;
    const user = await store.findUserByEmail(email);
    if (!user) throw new DomainError('Demo account is not available.', 404);
    const { passwordHash: _passwordHash, ...safeUser } = user;
    res.json({ user: safeUser, token: signSession(safeUser) });
  }));

  authRouter.get('/auth/me', (req, res) => res.json({ user: userOf(req) }));
  authRouter.get('/providers/:id/contact', requireRole('consumer'), asyncHandler(async (req, res) => {
    const provider = await store.getProvider(req.params.id);
    if (!provider) throw new DomainError('Provider not found.', 404);
    const phoneNumber = await store.getProviderContactPhone(provider.id);
    res.json({ phoneNumber });
  }));
  authRouter.get('/wallets', requireRole('consumer'), asyncHandler(async (req, res) => {
    res.json({ wallets: await store.listConsumerWallets(userOf(req).id) });
  }));
  authRouter.post('/wallets/challenge', requireRole('consumer'), asyncHandler(async (req, res) => {
    const input = parse(consumerWalletChallengeSchema, req.body);
    if (!stellarConfig.enabled) throw new DomainError('Wallet ownership challenges require Stellar Testnet configuration.', 503);
    const nonce = randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + 5 * 60 * 1000);
    const unsignedXdr = prepareWalletOwnershipChallenge(input.publicKey, nonce);
    await store.beginConsumerWalletLink({ userId: userOf(req).id, publicKey: input.publicKey, adapter: input.adapter, challengeNonce: nonce, challengeXdr: unsignedXdr, expiresAt });
    res.json({ publicKey: input.publicKey, network: 'testnet', unsignedXdr, expiresAt: expiresAt.toISOString() });
  }));
  authRouter.post('/wallets/verify', requireRole('consumer'), asyncHandler(async (req, res) => {
    const input = parse(consumerWalletProofSchema, req.body);
    const challenge = await store.findConsumerWalletChallenge(userOf(req).id, input.publicKey);
    if (!challenge) throw new DomainError('No active wallet challenge exists. Start wallet connection again.', 409);
    verifyWalletOwnershipChallenge(input.publicKey, challenge.challengeNonce, challenge.challengeXdr, input.signedXdr);
    const wallet = await store.completeConsumerWalletLink({ userId: userOf(req).id, publicKey: input.publicKey, challengeNonce: challenge.challengeNonce });
    res.json({ wallet });
  }));
  authRouter.delete('/wallets/:walletId', requireRole('consumer'), asyncHandler(async (req, res) => {
    res.json({ wallet: await store.disconnectConsumerWallet(userOf(req).id, req.params.walletId) });
  }));
  authRouter.get('/provider/listings', requireRole('provider'), asyncHandler(async (req, res) => {
    const listings = await store.listProviderListings(userOf(req).id);
    res.json({ providers: await Promise.all(listings.map((provider) => providerWithDocumentGatedVerification(store, provider))) });
  }));
  authRouter.patch('/account/location', requireRole('consumer'), asyncHandler(async (req, res) => {
    const input = parse(locationSchema, req.body);
    res.json({ user: await store.updateUserLocation(userOf(req).id, input.state, input.city) });
  }));
  authRouter.get('/dashboard', asyncHandler(async (req, res) => {
    const user = userOf(req);
    if (user.role === 'admin') return res.json(await adminOverview(store, user));
    const [storedRequests, subscriptions, storedPayments] = await Promise.all([store.listRequests(user), store.listSubscriptions(user), store.listPayments(user)]);
    const [requests, paymentsWithCurrentVerification] = await Promise.all([
      Promise.all(storedRequests.map((request) => requestWithCurrentProviderVerification(store, request))),
      Promise.all(storedPayments.map((payment) => paymentWithCurrentProviderVerification(store, payment))),
    ]);
    const payments = withIndicativeNgnEstimates(paymentsWithCurrentVerification);
    const storedProvider = user.role === 'provider' ? await store.getProviderByUser(user.id, selectedProviderId(req)) : undefined;
    const provider = storedProvider ? await providerWithDocumentGatedVerification(store, storedProvider) : undefined;
    res.json({ user, provider, requests, subscriptions, payments, stats: { requests: requests.length, activeRequests: requests.filter((request) => ['Accepted', 'Active'].includes(request.status)).length, subscriptions: subscriptions.filter((item) => item.status === 'Active').length, payments: payments.length } });
  }));

  authRouter.post('/requests', requireRole('consumer'), asyncHandler(async (req, res) => {
    const input = parse(requestSchema, req.body);
    const request = await store.createRequest({ consumer: userOf(req), ...input });
    res.status(201).json({ request: await requestWithCurrentProviderVerification(store, request) });
  }));
  authRouter.get('/requests', asyncHandler(async (req, res) => {
    const requests = await store.listRequests(userOf(req));
    res.json({ requests: await Promise.all(requests.map((request) => requestWithCurrentProviderVerification(store, request))) });
  }));
  authRouter.get('/requests/:id/messages', requireRole('consumer', 'provider'), asyncHandler(async (req, res) => {
    res.json({ messages: await store.listRequestMessages(req.params.id, userOf(req)) });
  }));
  authRouter.post('/requests/:id/messages', requireRole('consumer', 'provider'), asyncHandler(async (req, res) => {
    const input = parse(requestMessageSchema, req.body);
    res.status(201).json({ message: await store.sendRequestMessage({ requestId: req.params.id, actor: userOf(req), body: input.body }) });
  }));
  authRouter.patch('/requests/:id/status', asyncHandler(async (req, res) => {
    const input = parse(statusSchema, req.body);
    const request = await store.transitionRequest(req.params.id, input.status, userOf(req));
    res.json({ request: await requestWithCurrentProviderVerification(store, request) });
  }));
  authRouter.get('/subscriptions', asyncHandler(async (req, res) => res.json({ subscriptions: await store.listSubscriptions(userOf(req)) })));
  authRouter.patch('/subscriptions/:id/status', requireRole('consumer', 'provider', 'admin'), asyncHandler(async (req, res) => {
    const input = parse(subscriptionStatusSchema, req.body);
    res.json({ subscription: await store.updateSubscription(req.params.id, input.status, userOf(req)) });
  }));
  authRouter.get('/payments', asyncHandler(async (req, res) => {
    const payments = await store.listPayments(userOf(req));
    const currentVerificationPayments = await Promise.all(payments.map((payment) => paymentWithCurrentProviderVerification(store, payment)));
    res.json({ payments: withIndicativeNgnEstimates(currentVerificationPayments) });
  }));
  authRouter.post('/payments/demo', requireRole('consumer'), requirePaymentFlowsEnabled, asyncHandler(async (req, res) => {
    const input = parse(z.object({ requestId: z.string().min(1) }), req.body);
    res.status(201).json({ payment: await store.createDemoPayment({ consumer: userOf(req), requestId: input.requestId }) });
  }));
  authRouter.post('/payments/stellar/estimate', requireRole('consumer'), requirePaymentFlowsEnabled, asyncHandler(async (req, res) => {
    const input = parse(stellarEstimateSchema, req.body);
    const ngnPerXlm = demonstrationNgNPerXlm();
    res.json({
      amountXlm: input.amountXlm,
      amountNgnEstimate: estimateNgnFromXlm(input.amountXlm, ngnPerXlm),
      ngnPerXlm,
      demonstrationOnly: true,
    });
  }));
  authRouter.post('/payments/stellar/quote', requireRole('consumer'), requirePaymentFlowsEnabled, asyncHandler(async (req, res) => {
    const input = parse(stellarQuoteSchema, req.body);
    const quote = await store.createStellarQuote({
      consumer: userOf(req), requestId: input.requestId, providerId: input.providerId, planId: input.planId, source: input.source,
    });
    const body = quotePayload(quote);
    res.status(201).json({ ...body, quote: body });
  }));
  authRouter.post('/payments/stellar/prepare', requireRole('consumer'), requirePaymentFlowsEnabled, asyncHandler(async (req, res) => {
    const input = parse(stellarPrepareSchema, req.body);
    const user = userOf(req);
    const direct = Boolean(input.providerId);
    const requestId = input.requestId;
    const providerId = input.providerId;
    const ownedPayments = await store.listPayments(user);
    let payment: Payment | undefined;
    let quote: PaymentQuote | undefined;
    let directProvider: Awaited<ReturnType<Store['getProvider']>>;
    const assertBrowserAmountMatches = (expected: string) => {
      if (!input.amountAsset) return;
      try {
        if (normalizeStellarAmount(input.amountAsset) !== normalizeStellarAmount(expected)) {
          throw new DomainError('The XLM amount does not match the backend quotation. Use the quoted amount.', 409);
        }
      } catch (error) {
        if (error instanceof DomainError && error.statusCode === 409) throw error;
        throw new DomainError('The XLM amount is invalid or does not match the quotation.', 409);
      }
    };

    if (direct) {
      directProvider = await store.getProvider(providerId!);
      if (!directProvider) throw new DomainError('Provider not found.', 404);
      if (input.planId) {
        assertProviderPaymentEligibility(directProvider, true, true);
        quote = await store.findStellarQuote(input.quoteId!);
        if (!quote) throw new DomainError('Quote not found. Request a new quotation.', 404);
        await assertQuoteContext(user, quote, undefined, input.source, providerId, input.planId);
        assertQuoteNotExpired(quote);
        assertBrowserAmountMatches(quote.amountXlm);
        payment = ownedPayments.find((item) => item.stellarQuoteId === quote!.quoteId);
        if (input.paymentId && payment?.id !== input.paymentId) throw new DomainError('The payment does not match this quote.', 409);
        if (!payment) {
          payment = await store.createDirectStellarPayment({
            consumer: user, providerId: providerId!, planId: input.planId, source: input.source, amountAsset: input.amountAsset, quote,
          });
        }
        await assertPaymentQuote(user, payment, quote.quoteId);
        assertBrowserAmountMatches(payment.amountAsset);
      } else {
        const amount = normalizeStellarAmount(input.amountAsset!);
        payment = input.paymentId
          ? ownedPayments.find((item) => item.id === input.paymentId)
          : ownedPayments.find((item) => item.paymentType === 'direct' && !item.planId && !item.stellarQuoteId
            && item.providerId === providerId && item.stellarSource === input.source && item.amountAsset === amount && item.status === 'Pending' && !item.stellarTxHash);
        if (input.paymentId && (!payment || payment.paymentType !== 'direct' || payment.providerId !== providerId
          || payment.planId || payment.stellarQuoteId || payment.stellarSource !== input.source || payment.amountAsset !== amount)) {
          throw new DomainError('The prepared wallet transfer does not match this provider, amount, or consumer wallet.', 409);
        }
        if (!payment) {
          payment = await store.createDirectStellarPayment({
            consumer: user, providerId: providerId!, source: input.source, amountAsset: amount,
          });
        }
      }
    } else {
      if (input.quoteId) {
        quote = await store.findStellarQuote(input.quoteId);
        if (!quote) throw new DomainError('Quote not found. Request a new quotation.', 404);
        await assertQuoteContext(user, quote, requestId!, input.source);
        assertQuoteNotExpired(quote);
        assertBrowserAmountMatches(quote.amountXlm);
        payment = ownedPayments.find((item) => item.stellarQuoteId === quote!.quoteId);
        if (input.paymentId && payment?.id !== input.paymentId) throw new DomainError('The payment does not match this quote.', 409);
      } else if (input.paymentId) {
        payment = ownedPayments.find((item) => item.id === input.paymentId);
        if (!payment) throw new DomainError('Payment not found.', 404);
        if (payment.stellarQuoteId) quote = await store.findStellarQuote(payment.stellarQuoteId);
      } else {
        payment = ownedPayments.find((item) => !item.demo && item.paymentType !== 'direct' && item.status === 'Pending' && !item.stellarTxHash
          && item.requestId === requestId && item.stellarSource === input.source && item.stellarQuoteId && hasLiveQuote(item));
        if (payment?.stellarQuoteId) quote = await store.findStellarQuote(payment.stellarQuoteId);
      }
      if (payment) {
        if (!quote && payment.stellarQuoteId) quote = await store.findStellarQuote(payment.stellarQuoteId);
        if (!quote) throw new DomainError('The original quote could not be found. Start a new quotation.', 409);
        await assertPaymentQuote(user, payment, quote.quoteId);
        assertBrowserAmountMatches(payment.amountAsset);
      } else {
        quote ??= await store.createStellarQuote({ consumer: user, requestId: requestId!, source: input.source });
        assertBrowserAmountMatches(quote.amountXlm);
        payment = await store.createStellarPayment({
          consumer: user, requestId: requestId!, source: input.source, amountAsset: quote.amountXlm, quote,
        });
      }
    }

    if (!payment) throw new DomainError('Payment could not be prepared.', 409);
    const routingProvider = direct ? await store.getProvider(providerId!) : undefined;
    const expectedDestination = routingProvider ? providerTestnetDestination(routingProvider) : undefined;
    const routingMatches = direct
      ? payment.paymentType === 'direct' && payment.providerId === providerId && payment.stellarDestination === expectedDestination
      : payment.paymentType !== 'direct' && payment.requestId === requestId;
    if (payment.demo || payment.status !== 'Pending' || payment.stellarTxHash || !routingMatches
      || payment.stellarSource !== input.source) {
      throw new DomainError('Payment details do not match this preparation or are no longer pending.', 409);
    }
    // Both flows use the same backend XDR construction and validation. Request
    // amounts have already been checked against their persisted quote.
    const prepared = await prepareStellarPayment(payment);
    const feeStroops = prepared.networkFeeStroops ?? payment.stellarNetworkFeeStroops;
    const fee = prepared.networkFee ?? (feeStroops ? formatStellarUnits(feeStroops) : payment.stellarNetworkFee);
    const update: PaymentUpdate = {
      status: 'Pending', stellarPreparedHash: prepared.txHash,
      expectedStatus: 'Pending', expectedTxHash: null,
      ...(feeStroops && fee ? { stellarNetworkFee: fee, stellarNetworkFeeStroops: feeStroops } : {}),
    };
    const updated = await store.updatePayment(payment.id, update);
    const quoteBody = quote ? {
      ...quotePayload(quote),
      networkFee: updated.stellarNetworkFee ?? quote.networkFee,
      networkFeeStroops: updated.stellarNetworkFeeStroops ?? quote.networkFeeStroops,
    } : undefined;
    res.json({
      ...prepared, payment: updated,
      ...(quoteBody ? {
        quote: quoteBody, quoteId: quoteBody.quoteId, ngnPerXlm: quoteBody.ngnPerXlm,
        amountXlm: quoteBody.amountXlm, expiresAt: quoteBody.expiresAt, networkFee: quoteBody.networkFee,
      } : {}),
    });
  }));
  authRouter.post('/payments/:id/stellar/submit', requireRole('consumer'), requirePaymentFlowsEnabled, asyncHandler(async (req, res) => {
    const input = parse(stellarSubmitSchema, req.body);
    const initial = (await store.listPayments(userOf(req))).find((item) => item.id === req.params.id);
    if (!initial) throw new DomainError('Payment not found.', 404);
    if (initial.demo) throw new DomainError('Demo payment records cannot be submitted to Stellar.', 400);
    return withPaymentLock(initial.id, async () => {
      const payment = (await store.listPayments(userOf(req))).find((item) => item.id === initial.id)!;
      const terminal = ['Verified', 'Failed', 'Refunded'].includes(payment.status);
      // A recorded hash is reconciliation, not a new submission. It remains
      // verifiable after quote expiry or a provider-profile rotation. Legacy
      // unquoted terminal/submitted history is retained as well.
      const existingSubmission = payment.status !== 'Pending' && Boolean(payment.stellarTxHash);
      if (!existingSubmission && payment.paymentType === 'direct') {
        const provider = await store.getProvider(payment.providerId);
        if (!provider) throw new DomainError('Provider not found.', 404);
        if (payment.planId) assertProviderPaymentEligibility(provider, true, true);
      }
      const needsQuoteValidation = Boolean(payment.stellarQuoteId) || Boolean(input.quoteId)
        || (!existingSubmission && payment.paymentType !== 'direct');
      if (needsQuoteValidation) {
        await assertPaymentQuote(userOf(req), payment, input.quoteId, !existingSubmission, !existingSubmission);
      }
      if (!terminal && !existingSubmission) await assertDirectDestinationCurrent(payment);
      const transaction = decodeAndValidateStellarPayment(payment, input.signedXdr);
      const actualXlm = stellarTransactionAmount(transaction);
      const feeStroops = stellarTransactionFeeStroops(transaction);
      const evidence = {
        stellarActualXlm: actualXlm,
        stellarNetworkFee: formatStellarUnits(feeStroops), stellarNetworkFeeStroops: feeStroops,
      };
      if (transaction.signatures.length === 0) throw new DomainError('The transaction has no signatures. Sign it with VARIAL before submission.', 400);
      const txHash = stellarTransactionHash(transaction);
      if (payment.stellarPreparedHash && payment.stellarPreparedHash !== txHash) throw new DomainError('Signed transaction is not the exact transaction prepared by the backend.', 409);
      if (payment.stellarTxHash && payment.stellarTxHash !== txHash) throw new DomainError('Signed transaction hash does not match the backend-recorded hash.', 409);
      const duplicate = await store.findPaymentByStellarTxHash(txHash);
      if (duplicate && duplicate.id !== payment.id) throw new DomainError(`This transaction is already attached to payment ${duplicate.id}.`, 409);
      if (payment.status === 'Refunded') throw new DomainError('A refunded payment cannot be submitted again.', 409);

      // Even an already-terminal record is checked against Horizon again. A
      // VARIAL signing response or an early return is never proof of success.
      if (payment.status === 'Verified' || payment.status === 'Failed') {
        if (!payment.stellarTxHash) throw new DomainError('This terminal payment has no transaction hash to verify.', 409);
        const outcome = await reconcileStellarPayment(payment);
        if (outcome.status === 'Verification pending') {
          return res.json({ payment, txHash: payment.stellarTxHash, verification: payment.status, explorerUrl: explorerUrl(payment.stellarTxHash), message: `The existing ${payment.status} record was retained because a fresh Horizon check is unavailable.` });
        }
        if (outcome.status !== payment.status) throw new DomainError('Canonical Horizon evidence conflicts with the stored terminal payment state. Manual review is required.', 409);
        const updated = await store.updatePayment(payment.id, { ...evidence, status: payment.status, stellarTxHash: txHash, ledger: outcome.ledger, expectedStatus: payment.status, expectedTxHash: txHash });
        return res.json(stellarPayload(updated, outcome));
      }

      if (!payment.stellarPreparedHash || payment.stellarPreparedHash !== txHash) throw new DomainError('Prepare this payment again so the backend can issue the exact transaction to sign.', 409);
      const claimed = await store.updatePayment(payment.id, {
        ...evidence, status: 'Submitted', stellarTxHash: txHash,
        expectedStatus: payment.status, expectedTxHash: payment.stellarTxHash ?? null,
      });
      let outcome: StellarPaymentOutcome;
      try {
        outcome = await submitAndVerifyStellarPayment(claimed, input.signedXdr);
      } catch (error) {
        // The hash is known, but the network outcome is not. Keep it pending for
        // reconciliation rather than incorrectly marking the payment failed.
        await store.updatePayment(payment.id, { status: 'Verification pending', expectedStatus: 'Submitted', expectedTxHash: txHash }).catch(() => undefined);
        throw error;
      }
      if (outcome.status === 'Verification pending') {
        const updated = await store.updatePayment(payment.id, { status: 'Verification pending', stellarTxHash: txHash, expectedStatus: 'Submitted', expectedTxHash: txHash });
        return res.status(202).json(stellarPayload(updated, outcome));
      }
      const updated = await store.updatePayment(payment.id, {
        status: outcome.status, stellarTxHash: outcome.txHash, ledger: outcome.ledger,
        expectedStatus: 'Submitted', expectedTxHash: txHash,
      });
      return res.json(stellarPayload(updated, outcome));
    });
  }));

  authRouter.post('/payments/:id/stellar/reconcile', requireRole('consumer'), requirePaymentFlowsEnabled, asyncHandler(async (req, res) => {
    const initial = (await store.listPayments(userOf(req))).find((item) => item.id === req.params.id);
    if (!initial) throw new DomainError('Payment not found.', 404);
    if (initial.demo) throw new DomainError('Demo payment records cannot be reconciled with Stellar.', 400);
    return withPaymentLock(initial.id, async () => {
      const payment = (await store.listPayments(userOf(req))).find((item) => item.id === initial.id)!;
      if (payment.stellarQuoteId) {
        await assertPaymentQuote(userOf(req), payment, undefined, false, false);
      }
      if (!payment.stellarTxHash) throw new DomainError('This payment has no backend-recorded transaction hash to reconcile.', 409);
      if (payment.status === 'Refunded') throw new DomainError('A refunded payment cannot be reconciled as a new submission.', 409);
      const txHash = payment.stellarTxHash;
      const outcome = await reconcileStellarPayment(payment);
      if (outcome.status === 'Verification pending') {
        if (payment.status === 'Verified' || payment.status === 'Failed') {
          return res.json({ payment, txHash, verification: payment.status, explorerUrl: explorerUrl(txHash), message: `The existing ${payment.status} record was retained because a fresh Horizon check is unavailable.` });
        }
        const updated = await store.updatePayment(payment.id, { status: 'Verification pending', expectedStatus: payment.status, expectedTxHash: txHash });
        return res.status(202).json(stellarPayload(updated, outcome));
      }
      if ((payment.status === 'Verified' || payment.status === 'Failed') && outcome.status !== payment.status) {
        throw new DomainError('Canonical Horizon evidence conflicts with the stored terminal payment state. Manual review is required.', 409);
      }
      const updated = await store.updatePayment(payment.id, {
        status: outcome.status, stellarTxHash: txHash, ledger: outcome.ledger,
        expectedStatus: payment.status, expectedTxHash: txHash,
      });
      return res.json(stellarPayload(updated, outcome));
    });
  }));
  authRouter.get('/payments/:id/soroban/invocations', asyncHandler(async (req, res) => {
    const user = userOf(req);
    const payment = (await store.listPayments(user)).find((item) => item.id === req.params.id);
    if (!payment) throw new DomainError('Payment not found.', 404);
    const invocations = await store.listSorobanInvocations(payment.id);
    // signedXdr is a recovery credential, not payment-history data. Keep it
    // backend-only even when an administrator requests this public history.
    res.json({ invocations: invocations.map(({ signedXdr: _signedXdr, operator: _operator, ...item }) => item) });
  }));

  authRouter.post('/payments/:id/soroban/record', requireRole('consumer', 'admin'), requirePaymentFlowsEnabled, asyncHandler(async (req, res) => {
    const input = parse(sorobanRecordSchema, req.body);
    const initial = await ownedPayment(userOf(req), req.params.id);
    return withPaymentLock(initial.id, async () => {
      const user = userOf(req);
      const payment = await ownedPayment(user, initial.id);
      const requested = input.status;
      if (payment.status === 'Refunded') throw new DomainError('A refunded payment cannot be submitted again.', 409);
      if (requested === 'Verified' || requested === 'Refunded') {
        if (user.role !== 'admin') throw new DomainError('Only the contract administrator can mark a Soroban reference Verified or Refunded.', 403);
        const horizon = await reconcileStellarPayment(payment);
        if (requested === 'Verified' && horizon.status !== 'Verified') throw new DomainError('Canonical Horizon evidence must verify the Testnet payment before a Soroban reference can be verified.', 409);
        if (requested === 'Refunded' && payment.status !== 'Verified' && payment.soroban?.status !== 'Verified') throw new DomainError('Only a verified payment can be refunded.', 409);
      }
      if (payment.stellarTxHash) {
        const duplicate = await store.findPaymentBySorobanPaymentTxHash(payment.stellarTxHash);
        if (duplicate && duplicate.id !== payment.id) throw new DomainError(`This payment transaction is already attached to payment ${duplicate.id}.`, 409);
      }
      const current = payment.soroban;
      if (current && ['Verified', 'Failed', 'Refunded'].includes(current.status)
        && (current.status !== requested || current.status !== 'Verified' || requested !== 'Refunded')) {
        return res.json({ payment, soroban: current, message: `The Soroban reference is already ${current.status}. Reconcile it instead of submitting a conflicting invocation.` });
      }
      const attempts = await store.listSorobanInvocations(payment.id);
      const latest = attempts.at(-1);
      const retry = latest && (latest.requestedStatus ?? latest.status) === requested ? latest : undefined;
      if (retry && ['Verified', 'Failed', 'Refunded'].includes(retry.status)) {
        const publicRecord = current ?? {
          reference: retry.reference, contractId: retry.contractId, paymentTxHash: retry.paymentTxHash,
          invocationHash: retry.invocationHash, status: retry.status, ledger: retry.ledger,
          error: retry.error, createdAt: retry.createdAt, updatedAt: retry.createdAt,
        };
        return res.json({ payment, soroban: publicRecord, message: `The ${retry.status} Soroban state is terminal; use reconciliation rather than submitting it again.` });
      }
      if (retry?.signedXdr) {
        const attempt = {
          reference: retry.reference, contractId: retry.contractId, paymentTxHash: retry.paymentTxHash,
          invocationHash: retry.invocationHash, source: retry.operator, signedXdr: retry.signedXdr,
          networkPassphrase: retry.networkPassphrase, requestedStatus: requested,
        };
        const outcome = await submitSorobanSignedInvocation({
          signedXdr: retry.signedXdr, invocationHash: retry.invocationHash, contractId: retry.contractId,
          method: 'record_payment_reference', source: retry.operator, networkPassphrase: retry.networkPassphrase,
          reference: retry.reference, paymentTxHash: retry.paymentTxHash,
        });
        const updated = await applySorobanOutcome(user, payment, attempt, outcome);
        return res.status(outcome.status === 'Verification pending' ? 202 : 200).json(sorobanPayload(updated, outcome));
      }
      if (retry) {
        const outcome = await reconcileSorobanPayment(payment);
        return res.status(202).json({ payment, soroban: outcome, message: 'No backend-signed retry envelope is stored. Reconcile the existing reference; a new invocation was not created.' });
      }
      if (current && !canTransitionSorobanStatus(current.status, requested)) {
        assertSorobanTransition(current.status, requested);
      }
      const prepared = await prepareSorobanPaymentReference({ payment, status: requested });
      const result = await submitPreparedSorobanAttempt(user, payment, { ...prepared, requestedStatus: requested });
      return res.status(result.outcome.status === 'Verification pending' ? 202 : 200).json(sorobanPayload(result.payment, result.outcome));
    });
  }));

  authRouter.post('/payments/:id/soroban/reconcile', requireRole('consumer', 'admin'), requirePaymentFlowsEnabled, asyncHandler(async (req, res) => {
    const retryInput = parse(sorobanRetrySchema, req.body);
    const initial = await ownedPayment(userOf(req), req.params.id);
    return withPaymentLock(initial.id, async () => {
      const user = userOf(req);
      const payment = await ownedPayment(user, initial.id);
      if (!payment.stellarTxHash) throw new DomainError('A backend-recorded Horizon payment hash is required for combined reconciliation.', 409);
      let reconciliationPayment = payment;
      if (retryInput?.invocationHash) {
        const selected = await store.findSorobanInvocation(payment.id, retryInput.invocationHash);
        if (!selected) throw new DomainError('Soroban invocation not found for this payment.', 404);
        if (payment.soroban && (selected.reference !== payment.soroban.reference || selected.contractId !== payment.soroban.contractId)) {
          throw new DomainError('The selected invocation belongs to a different Soroban reference.', 409);
        }
        const base = payment.soroban ?? {
          reference: selected.reference, contractId: selected.contractId, paymentTxHash: selected.paymentTxHash,
          invocationHash: selected.invocationHash, status: selected.status,
          createdAt: selected.createdAt, updatedAt: selected.createdAt,
        };
        reconciliationPayment = { ...payment, soroban: {
          ...base, reference: selected.reference, contractId: selected.contractId,
          invocationHash: selected.invocationHash, paymentTxHash: selected.paymentTxHash ?? base.paymentTxHash,
        } };
      }
      // These are independent evidence boundaries. Neither response is used as
      // a substitute for the other.
      const horizon = await reconcileStellarPayment(payment);
      const soroban = await reconcileSorobanPayment(reconciliationPayment);
      const current = payment.soroban;
      const storedInvocation = soroban.invocationHash
        ? await store.findSorobanInvocation(payment.id, soroban.invocationHash) : undefined;
      if (storedInvocation) {
        await store.updateSorobanInvocation(storedInvocation.invocationHash, {
          status: soroban.invocationStatus ?? soroban.status, ledger: soroban.ledger,
          error: soroban.invocationStatus === 'Failed' || soroban.status === 'Verification pending' ? soroban.message : '',
        });
      }
      if (current || storedInvocation || soroban.status !== 'Verification pending') {
        if (!current || canTransitionSorobanStatus(current.status, soroban.status)) {
          await store.updateSorobanPayment(payment.id, {
            reference: soroban.reference, contractId: soroban.contractId, paymentTxHash: soroban.paymentTxHash,
            invocationHash: storedInvocation?.invocationHash, status: soroban.status, ledger: soroban.ledger,
            error: soroban.status === 'Failed' || soroban.status === 'Verification pending' ? soroban.message : '',
            expectedStatus: current?.status, expectedInvocationHash: current?.invocationHash ?? null,
          });
        }
      }
      let updated = await reloadPayment(user, payment.id);
      const verification = combinePaymentVerification(horizon, soroban, updated.status);
      if (!['Verified', 'Failed', 'Refunded'].includes(updated.status) && verification.status !== updated.status) {
        let next = updated;
        // Pending -> Verified is intentionally not a direct application
        // transition. Claim the known hash first, then apply canonical evidence.
        if (verification.status === 'Verified' && next.status === 'Pending') {
          next = await store.updatePayment(next.id, {
            status: 'Submitted', stellarTxHash: horizon.txHash, ledger: horizon.ledger,
            expectedStatus: 'Pending', expectedTxHash: next.stellarTxHash ?? null,
          });
        }
        updated = await store.updatePayment(next.id, {
          status: verification.status, stellarTxHash: horizon.txHash, ledger: horizon.ledger,
          expectedStatus: next.status, expectedTxHash: next.stellarTxHash ?? null,
        });
      }
      return res.status(verification.status === 'Verification pending' ? 202 : 200).json({
        payment: updated, horizon, soroban, verification, message: verification.message,
        explorerUrl: explorerUrl(payment.stellarTxHash!), sorobanExplorerUrl: soroban.invocationHash ? explorerUrl(soroban.invocationHash) : undefined,
      });
    });
  }));

  authRouter.post('/providers/:id/reviews', requireRole('consumer'), asyncHandler(async (req, res) => {
    const input = parse(reviewSchema, req.body);
    res.status(201).json({ review: await store.createReview({ consumer: userOf(req), providerId: req.params.id, ...input }) });
  }));
  authRouter.get('/complaints', asyncHandler(async (req, res) => res.json({ complaints: await store.listComplaints(userOf(req)) })));
  authRouter.post('/complaints', asyncHandler(async (req, res) => {
    const input = parse(complaintSchema, req.body);
    res.status(201).json({ complaint: await store.createComplaint({ reporter: userOf(req).email, ...input }) });
  }));

  authRouter.get('/provider/me', requireRole('provider'), asyncHandler(async (req, res) => {
    const provider = await store.getProviderByUser(userOf(req).id, selectedProviderId(req));
    if (!provider) throw new DomainError('Provider profile not found.', 404);
    res.json({ provider: providerOwnerPayload(await providerWithDocumentGatedVerification(store, provider)) });
  }));
  authRouter.patch('/provider/me', requireRole('provider'), asyncHandler(async (req, res) => {
    const input = parse(providerInputSchema, req.body);
    const provider = await store.updateProvider(userOf(req).id, input, selectedProviderId(req));
    res.json({ provider: providerOwnerPayload(await providerWithDocumentGatedVerification(store, provider)) });
  }));
  authRouter.patch('/provider/me/wallet', requireRole('provider'), asyncHandler(async (req, res) => {
    const input = parse(providerWalletSchema, req.body);
    const provider = await store.updateProviderWallet({
      userId: userOf(req).id, providerId: selectedProviderId(req), actor: userOf(req), stellarPublicKey: input.stellarPublicKey, stellarNetwork: input.stellarNetwork,
    });
    res.json({ provider: providerPayload(await providerWithDocumentGatedVerification(store, provider)) });
  }));
  authRouter.get('/provider/me/verification', requireRole('provider'), asyncHandler(async (req, res) => {
    const provider = await store.getProviderByUser(userOf(req).id, selectedProviderId(req));
    if (!provider) throw new DomainError('Provider profile not found.', 404);
    res.json({ records: await store.listVerificationRecords(provider.id) });
  }));
  authRouter.post('/provider/me/verification/documents', requireRole('provider'), express.raw({ type: ['application/pdf', 'image/jpeg', 'image/png'], limit: '10mb' }), asyncHandler(async (req, res) => {
    const provider = await store.getProviderByUser(userOf(req).id, selectedProviderId(req));
    if (!provider) throw new DomainError('Provider profile not found.', 404);
    const encodedName = req.get('x-document-name');
    let decodedName = '';
    try { decodedName = decodeURIComponent(encodedName ?? ''); } catch { throw new DomainError('The document filename is invalid.', 400); }
    const metadata = parse(providerVerificationUploadMetadataSchema, {
      name: decodedName.replaceAll('/', ' ').replaceAll('\\', ' ').replace(/[\x00-\x1f\x7f]/g, ' ').trim(), category: req.get('x-document-category'),
    });
    if (!Buffer.isBuffer(req.body) || req.body.length === 0) throw new DomainError('Choose a PDF, JPG or PNG file to upload.', 400);
    if (req.body.length > 10 * 1024 * 1024) throw new DomainError('Each verification file must be 10 MB or smaller.', 413);
    const detectedType = (Object.keys(verificationFileTypes) as Array<keyof typeof verificationFileTypes>)
      .find((type) => verificationFileTypes[type].matches(req.body as Buffer));
    if (!detectedType) throw new DomainError('The file contents are not a supported PDF, JPG or PNG document.', 400);
    const id = randomUUID();
    const uploadedAt = new Date().toISOString();
    const document = {
      id, ...metadata, contentType: detectedType, size: req.body.length,
      storagePath: `${provider.id}/${id}.${verificationFileTypes[detectedType].extension}`, uploadedAt,
    };
    await uploadPrivateVerificationDocument(document.storagePath, req.body as Buffer, detectedType);
    res.status(201).json({ document });
  }));
  authRouter.post('/provider/me/verification', requireRole('provider'), asyncHandler(async (req, res) => {
    const provider = await store.getProviderByUser(userOf(req).id, selectedProviderId(req));
    if (!provider) throw new DomainError('Provider profile not found.', 404);
    const input = parse(providerVerificationSubmissionSchema, req.body);
    const ids = new Set<string>();
    for (const document of input.documents) {
      if (ids.has(document.id)) throw new DomainError('A document was included more than once.', 400);
      ids.add(document.id);
      const extension = verificationFileTypes[document.contentType].extension;
      if (document.storagePath !== `${provider.id}/${document.id}.${extension}`) {
        throw new DomainError('A document does not belong to this provider account.', 403);
      }
      await assertPrivateVerificationDocumentExists(document.storagePath);
    }
    const record = await store.submitProviderVerification({
      providerId: provider.id,
      documents: input.documents.map((document) => ({ ...document, uploadedAt: new Date().toISOString() })),
    });
    res.status(201).json({ record });
  }));
  authRouter.get('/provider/me/verification/documents/:documentId', requireRole('provider'), asyncHandler(async (req, res) => {
    const provider = await store.getProviderByUser(userOf(req).id, selectedProviderId(req));
    if (!provider) throw new DomainError('Provider profile not found.', 404);
    const records = await store.listVerificationRecords(provider.id);
    const document = records.flatMap((record) => Array.isArray(record.documents) ? record.documents : [])
      .find((entry): entry is { id: string; name: string; contentType: string; storagePath: string } => Boolean(
        entry && typeof entry === 'object' && 'id' in entry && entry.id === req.params.documentId
        && 'name' in entry && typeof entry.name === 'string'
        && 'contentType' in entry && typeof entry.contentType === 'string'
        && 'storagePath' in entry && typeof entry.storagePath === 'string'
        && entry.storagePath.startsWith(`${provider.id}/`),
      ));
    if (!document) throw new DomainError('Verification document not found.', 404);
    const file = await downloadPrivateVerificationDocument(document.storagePath);
    if (file.contentType !== document.contentType) throw new DomainError('Stored verification document type does not match its submission.', 502);
    res.setHeader('Content-Type', file.contentType);
    res.setHeader('Content-Length', String(file.bytes.length));
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(document.name)}`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(file.bytes);
  }));
  authRouter.post('/provider/services', requireRole('provider'), asyncHandler(async (req, res) => {
    const input = parse(serviceInputSchema, req.body);
    res.status(201).json({ service: await store.createService(userOf(req).id, input, selectedProviderId(req)) });
  }));
  authRouter.patch('/provider/services/:serviceId', requireRole('provider'), asyncHandler(async (req, res) => {
    const input = parse(serviceInputSchema.partial(), req.body);
    res.json({ service: await store.updateService(userOf(req).id, req.params.serviceId, input) });
  }));
  authRouter.post('/provider/services/:serviceId/plans', requireRole('provider'), asyncHandler(async (req, res) => {
    const input = parse(planInputSchema, req.body);
    res.status(201).json({ plan: await store.createPlan(userOf(req).id, req.params.serviceId, input) });
  }));
  authRouter.patch('/provider/plans/:planId', requireRole('provider'), asyncHandler(async (req, res) => {
    const input = parse(planInputSchema.partial(), req.body);
    res.json({ plan: await store.updatePlan(userOf(req).id, req.params.planId, input) });
  }));

  authRouter.get('/admin/overview', requireRole('admin'), asyncHandler(async (req, res) => res.json(await adminOverview(store, userOf(req)))));
  authRouter.get('/admin/providers', requireRole('admin'), asyncHandler(async (_req, res) => res.json({ providers: await store.listProviders() })));
  authRouter.get('/admin/verifications', requireRole('admin'), asyncHandler(async (_req, res) => {
    const [providers, users, records] = await Promise.all([store.listProviders(), store.listUsers('provider'), store.listVerificationRecords()]);
    const providerById = new Map(providers.map((provider) => [provider.id, provider]));
    const submissions: Array<{ record: typeof records[number]; provider: { id: string; name: string; category: Provider['category']; verification: Provider['verification']; regulatoryNote: string }; owner?: { name: string; email: string } }> = [];
    const reviewedProviderIds = new Set<string>();
    for (const record of [...records].sort((left, right) => right.createdAt.localeCompare(left.createdAt))) {
      if (record.status !== 'Pending verification' || record.demo || !Array.isArray(record.documents) || record.documents.length === 0 || reviewedProviderIds.has(record.providerId)) continue;
      const provider = providerById.get(record.providerId);
      if (!provider || provider.demo || provider.verification !== 'Pending verification') continue;
      const owner = users.find((candidate) => candidate.id === provider.userId || candidate.providerIds?.includes(provider.id));
      reviewedProviderIds.add(provider.id);
      submissions.push({
        record,
        provider: { id: provider.id, name: provider.name, category: provider.category, verification: provider.verification, regulatoryNote: provider.regulatoryNote },
        owner: owner ? { name: owner.name, email: owner.email } : undefined,
      });
    }
    res.json({ submissions });
  }));
  authRouter.get('/admin/users', requireRole('admin'), asyncHandler(async (req, res) => {
    const role = req.query.role;
    if (role !== undefined && (typeof role !== 'string' || !['consumer', 'provider', 'admin'].includes(role))) throw new DomainError('Invalid user role filter.', 400);
    res.json({ users: await store.listUsers(role as User['role'] | undefined) });
  }));
  authRouter.patch('/admin/providers/:id/wallet', requireRole('admin'), asyncHandler(async (req, res) => {
    const input = parse(providerWalletSchema, req.body);
    const provider = await store.updateProviderWallet({
      providerId: req.params.id, actor: userOf(req), stellarPublicKey: input.stellarPublicKey, stellarNetwork: input.stellarNetwork,
    });
    res.json({ provider: providerPayload(await providerWithDocumentGatedVerification(store, provider)) });
  }));
  authRouter.get('/admin/providers/:providerId/verification/documents/:documentId', requireRole('admin'), asyncHandler(async (req, res) => {
    const provider = await store.getProvider(req.params.providerId);
    if (!provider || provider.demo) throw new DomainError('Verification document not found.', 404);
    const records = await store.listVerificationRecords(provider.id);
    const document = records.flatMap((record) => Array.isArray(record.documents) ? record.documents : [])
      .find((entry): entry is { id: string; name: string; contentType: string; storagePath: string } => Boolean(
        entry && typeof entry === 'object' && 'id' in entry && entry.id === req.params.documentId
        && 'name' in entry && typeof entry.name === 'string'
        && 'contentType' in entry && typeof entry.contentType === 'string'
        && 'storagePath' in entry && typeof entry.storagePath === 'string'
        && entry.storagePath.startsWith(`${provider.id}/`),
      ));
    if (!document) throw new DomainError('Verification document not found.', 404);
    const file = await downloadPrivateVerificationDocument(document.storagePath);
    if (file.contentType !== document.contentType) throw new DomainError('Stored verification document type does not match its submission.', 502);
    res.setHeader('Content-Type', file.contentType);
    res.setHeader('Content-Length', String(file.bytes.length));
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(document.name)}`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(file.bytes);
  }));
  authRouter.patch('/admin/providers/:id/verification', requireRole('admin'), asyncHandler(async (req, res) => {
    const input = parse(verificationSchema, req.body);
    const documents = input.documents ?? [];
    if (input.status === 'Verified (platform)') {
      if (documents.length === 0) throw new DomainError('Add supporting document metadata before platform verification.', 400);
      const submittedRecords = await store.listVerificationRecords(req.params.id);
      if (!hasSubmittedPrivateVerificationDocument(submittedRecords, req.params.id)) {
        throw new DomainError('A provider must upload and submit at least one verification document before being marked verified.', 400);
      }
    }
    res.json({ provider: await store.verifyProvider({ providerId: req.params.id, ...input, documents, reviewer: userOf(req) }) });
  }));
  authRouter.patch('/admin/complaints/:id', requireRole('admin'), asyncHandler(async (req, res) => {
    const input = parse(complaintStatusSchema, req.body);
    res.json({ complaint: await store.updateComplaint(req.params.id, input.status, userOf(req)) });
  }));
  authRouter.get('/admin/audit', requireRole('admin'), asyncHandler(async (_req, res) => res.json({ audit: await store.listAuditLogs() })));

  router.use(authRouter);
  return router;
}

function asyncHandler(fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>) {
  return (req: Request, res: Response, next: NextFunction) => { fn(req, res, next).catch(next); };
}
