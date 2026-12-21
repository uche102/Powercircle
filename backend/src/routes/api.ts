import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import { NIGERIAN_LOCATIONS } from '../lib/demo-data.js';
import { DomainError } from '../lib/errors.js';
import { hashPassword, verifyPassword } from '../lib/passwords.js';
import { prepareStellarPayment, submitAndVerifyStellarPayment, stellarConfig } from '../lib/stellar.js';
import { requireAuth, requireRole, signSession, type AuthRequest } from '../middleware/auth.js';
import type { Store, User } from '../types.js';
import {
  complaintSchema, complaintStatusSchema, subscriptionStatusSchema, locationSchema, loginSchema, planInputSchema,
  providerInputSchema, registerSchema, requestSchema, reviewSchema, serviceInputSchema,
  stellarPrepareSchema, stellarSubmitSchema, statusSchema, verificationSchema, parse,
} from '../lib/validation.js';

const userOf = (req: Request) => (req as AuthRequest).user;

async function adminOverview(store: Store, admin: User) {
  const [providers, users, requests, subscriptions, payments, complaints, audit, verificationRecords] = await Promise.all([
    store.listProviders(), store.listUsers(), store.listRequests(admin), store.listSubscriptions(admin), store.listPayments(admin), store.listComplaints(admin), store.listAuditLogs(), store.listVerificationRecords(),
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

export function createApiRouter(store: Store): Router {
  const router = Router();
  const authRouter = Router();
  authRouter.use(requireAuth(store));

  router.get('/health', (_req, res) => res.json({ ok: true, mode: store.mode, demo: store.mode === 'demo', stellar: { network: stellarConfig.network, enabled: stellarConfig.enabled, horizonUrl: stellarConfig.horizonUrl } }));
  router.get('/locations', (_req, res) => res.json({ locations: NIGERIAN_LOCATIONS }));
  router.get('/marketplace/stats', asyncHandler(async (_req, res) => {
    const providers = await store.listProviders();
    res.json({ providers: providers.length, locations: new Set(providers.flatMap((provider) => provider.serviceAreas.map((area) => area.state))).size, verified: providers.filter((provider) => provider.verification === 'Verified (platform)').length, demo: store.mode === 'demo' });
  }));
  router.get('/providers', asyncHandler(async (req, res) => {
    const providers = await store.listProviders({
      state: typeof req.query.state === 'string' ? req.query.state : undefined,
      city: typeof req.query.city === 'string' ? req.query.city : undefined,
      category: typeof req.query.category === 'string' ? req.query.category : undefined,
      availability: typeof req.query.availability === 'string' ? req.query.availability : undefined,
      customer: typeof req.query.customer === 'string' ? req.query.customer : undefined,
      billing: typeof req.query.billing === 'string' ? req.query.billing : undefined,
    });
    res.json({ providers, demo: store.mode === 'demo' });
  }));
  router.get('/providers/:id', asyncHandler(async (req, res) => {
    const provider = await store.getProvider(req.params.id);
    if (!provider) throw new DomainError('Provider not found.', 404);
    const reviews = await store.listReviews(provider.id);
    res.json({ provider, reviews, demo: store.mode === 'demo' || provider.demo });
  }));

  router.post('/auth/register', asyncHandler(async (req, res) => {
    const input = parse(registerSchema, req.body);
    const passwordHash = await hashPassword(input.password);
    const user = await store.createUser({ name: input.name, email: input.email, passwordHash, role: input.role, state: input.state, city: input.city, provider: input.provider ? { ...input.provider, stellarPublicKey: input.provider.stellarPublicKey || undefined } : undefined });
    res.status(201).json({ user, token: signSession(user) });
  }));
  router.post('/auth/login', asyncHandler(async (req, res) => {
    const input = parse(loginSchema, req.body);
    const user = await store.findUserByEmail(input.email);
    if (!user || !await verifyPassword(input.password, user.passwordHash)) throw new DomainError('Email or password is incorrect.', 401);
    const { passwordHash: _passwordHash, ...safeUser } = user;
    res.json({ user: safeUser, token: signSession(safeUser) });
  }));
  router.post('/auth/demo/:role', asyncHandler(async (req, res) => {
    if (store.mode !== 'demo') throw new DomainError('Demo sign-in is only available in demo mode.', 404);
    const role = req.params.role;
    if (!['consumer', 'provider', 'admin'].includes(role)) throw new DomainError('Unknown demo role.', 400);
    const email = role === 'provider' ? 'greengrid@demo.powercircle' : `${role}@demo.powercircle`;
    const user = await store.findUserByEmail(email);
    if (!user) throw new DomainError('Demo account is not available.', 404);
    const { passwordHash: _passwordHash, ...safeUser } = user;
    res.json({ user: safeUser, token: signSession(safeUser) });
  }));

  authRouter.get('/auth/me', (req, res) => res.json({ user: userOf(req) }));
  authRouter.patch('/account/location', requireRole('consumer'), asyncHandler(async (req, res) => {
    const input = parse(locationSchema, req.body);
    res.json({ user: await store.updateUserLocation(userOf(req).id, input.state, input.city) });
  }));
  authRouter.get('/dashboard', asyncHandler(async (req, res) => {
    const user = userOf(req);
    if (user.role === 'admin') return res.json(await adminOverview(store, user));
    const [requests, subscriptions, payments] = await Promise.all([store.listRequests(user), store.listSubscriptions(user), store.listPayments(user)]);
    const provider = user.role === 'provider' ? await store.getProviderByUser(user.id) : undefined;
    res.json({ user, provider, requests, subscriptions, payments, stats: { requests: requests.length, activeRequests: requests.filter((request) => ['Accepted', 'Active'].includes(request.status)).length, subscriptions: subscriptions.filter((item) => item.status === 'Active').length, payments: payments.length } });
  }));

  authRouter.post('/requests', requireRole('consumer'), asyncHandler(async (req, res) => {
    const input = parse(requestSchema, req.body);
    res.status(201).json({ request: await store.createRequest({ consumer: userOf(req), ...input }) });
  }));
  authRouter.get('/requests', asyncHandler(async (req, res) => res.json({ requests: await store.listRequests(userOf(req)) })));
  authRouter.patch('/requests/:id/status', asyncHandler(async (req, res) => {
    const input = parse(statusSchema, req.body);
    res.json({ request: await store.transitionRequest(req.params.id, input.status, userOf(req)) });
  }));
  authRouter.get('/subscriptions', asyncHandler(async (req, res) => res.json({ subscriptions: await store.listSubscriptions(userOf(req)) })));
  authRouter.patch('/subscriptions/:id/status', requireRole('consumer', 'provider', 'admin'), asyncHandler(async (req, res) => {
    const input = parse(subscriptionStatusSchema, req.body);
    res.json({ subscription: await store.updateSubscription(req.params.id, input.status, userOf(req)) });
  }));
  authRouter.get('/payments', asyncHandler(async (req, res) => res.json({ payments: await store.listPayments(userOf(req)) })));
  authRouter.post('/payments/demo', requireRole('consumer'), asyncHandler(async (req, res) => {
    const input = parse(z.object({ requestId: z.string().min(1) }), req.body);
    res.status(201).json({ payment: await store.createDemoPayment({ consumer: userOf(req), requestId: input.requestId }) });
  }));
  authRouter.post('/payments/stellar/prepare', requireRole('consumer'), asyncHandler(async (req, res) => {
    const input = parse(stellarPrepareSchema, req.body);
    let payment;
    let created = false;
    if (input.paymentId) {
      payment = (await store.listPayments(userOf(req))).find((item) => item.id === input.paymentId);
      if (!payment) throw new DomainError('Payment not found.', 404);
      if (payment.demo || payment.status !== 'Pending' || payment.stellarSource !== input.source || payment.amountAsset !== input.amountAsset) throw new DomainError('Payment details do not match this preparation or are no longer pending.', 409);
    } else {
      payment = await store.createStellarPayment({ consumer: userOf(req), requestId: input.requestId, source: input.source, amountAsset: input.amountAsset });
      created = true;
    }
    try {
      const prepared = await prepareStellarPayment(payment);
      res.json({ ...prepared, payment });
    } catch (error) {
      if (created || payment.status === 'Pending') await store.updatePayment(payment.id, { status: 'Failed' });
      throw error;
    }
  }));
  authRouter.post('/payments/:id/stellar/submit', requireRole('consumer'), asyncHandler(async (req, res) => {
    const input = parse(stellarSubmitSchema, req.body);
    const payment = (await store.listPayments(userOf(req))).find((item) => item.id === req.params.id);
    if (!payment) throw new DomainError('Payment not found.', 404);
    if (payment.demo) throw new DomainError('Demo payment records cannot be submitted to Stellar.', 400);
    if (payment.status === 'Verified' && payment.stellarTxHash) return res.json({ payment, txHash: payment.stellarTxHash, explorerUrl: `https://stellar.expert/explorer/testnet/tx/${payment.stellarTxHash}` });
    await store.updatePayment(payment.id, { status: 'Submitted' });
    try {
      const result = await submitAndVerifyStellarPayment({ ...payment, status: 'Submitted' }, input.signedXdr);
      const updated = await store.updatePayment(payment.id, { status: 'Verified', ...result });
      res.json({ payment: updated, txHash: result.txHash, explorerUrl: `https://stellar.expert/explorer/testnet/tx/${result.txHash}` });
    } catch (error) {
      await store.updatePayment(payment.id, { status: 'Failed' });
      throw error;
    }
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
    const provider = await store.getProviderByUser(userOf(req).id);
    if (!provider) throw new DomainError('Provider profile not found.', 404);
    res.json({ provider });
  }));
  authRouter.patch('/provider/me', requireRole('provider'), asyncHandler(async (req, res) => {
    const input = parse(providerInputSchema, req.body);
    res.json({ provider: await store.updateProvider(userOf(req).id, { ...input, stellarPublicKey: input.stellarPublicKey || undefined }) });
  }));
  authRouter.get('/provider/me/verification', requireRole('provider'), asyncHandler(async (req, res) => {
    const provider = await store.getProviderByUser(userOf(req).id);
    if (!provider) throw new DomainError('Provider profile not found.', 404);
    res.json({ records: await store.listVerificationRecords(provider.id) });
  }));
  authRouter.post('/provider/services', requireRole('provider'), asyncHandler(async (req, res) => {
    const input = parse(serviceInputSchema, req.body);
    res.status(201).json({ service: await store.createService(userOf(req).id, input) });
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
  authRouter.get('/admin/users', requireRole('admin'), asyncHandler(async (req, res) => {
    const role = req.query.role;
    if (role !== undefined && (typeof role !== 'string' || !['consumer', 'provider', 'admin'].includes(role))) throw new DomainError('Invalid user role filter.', 400);
    res.json({ users: await store.listUsers(role as User['role'] | undefined) });
  }));
  authRouter.patch('/admin/providers/:id/verification', requireRole('admin'), asyncHandler(async (req, res) => {
    const input = parse(verificationSchema, req.body);
    const documents = input.documents ?? [];
    if (input.status === 'Verified (platform)' && documents.length === 0) throw new DomainError('Add supporting document metadata before platform verification.', 400);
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
