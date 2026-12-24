import { randomUUID } from 'node:crypto';
import { isDemoProviderRecord, isDemoReviewRecord, isDemoVerificationRecord, isTestnetDemoProviderRecord } from './demo-records.js';
import { DomainError } from './errors.js';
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
  AuditEntry, AuthUser, Complaint, ConnectionRequest, RequestMessage, ConsumerWalletConnection, Payment, PaymentQuote, PaymentUpdate, Plan, PlanInput,
  Provider, ProviderCategory, ProviderFilters, ProviderInput, ProviderProjectEvidenceInput, RequestStatus, Review,
  Role, Service, ServiceInput, Store, Subscription, User, VerificationRecord,
  VerificationStatus, SorobanInvocation, SorobanPaymentStatus, SorobanRecord,
} from '../types.js';
import {
  assertSorobanInvocationTransition, assertSorobanTransition, optionalSorobanHash, validSorobanHash, validateSorobanReference,
} from './soroban-record.js';

/* The generated Prisma client is intentionally loaded only when DATABASE_URL is set.
 * This keeps the local demo usable without a database engine download. */
const roleToDb = { consumer: 'CONSUMER', provider: 'PROVIDER', admin: 'ADMIN' } as const;
const roleFromDb = { CONSUMER: 'consumer', PROVIDER: 'provider', ADMIN: 'admin' } as const;
const categoryToDb = { Solar: 'SOLAR', 'Mini-grid': 'MINI_GRID', 'Independent Power Producer': 'INDEPENDENT_POWER_PRODUCER', 'Commercial & Industrial': 'COMMERCIAL_INDUSTRIAL', 'Battery-backed': 'BATTERY_BACKED' } as const;
const categoryFromDb = { SOLAR: 'Solar', MINI_GRID: 'Mini-grid', INDEPENDENT_POWER_PRODUCER: 'Independent Power Producer', COMMERCIAL_INDUSTRIAL: 'Commercial & Industrial', BATTERY_BACKED: 'Battery-backed' } as const;
const verificationToDb = { 'Pending verification': 'PENDING_VERIFICATION', 'Verified (platform)': 'VERIFIED_PLATFORM', Rejected: 'REJECTED', Suspended: 'SUSPENDED' } as const;
const verificationFromDb = { PENDING_VERIFICATION: 'Pending verification', VERIFIED_PLATFORM: 'Verified (platform)', REJECTED: 'Rejected', SUSPENDED: 'Suspended' } as const;
const projectStatusFromDb = { DOCUMENTED: 'documented', OPERATIONAL: 'operational', COMPLETED: 'completed', ONGOING: 'ongoing', UNDER_CONSTRUCTION: 'under construction', PLANNED: 'planned', REGULATORY_RECORDED: 'regulatory-recorded' } as const;
const projectStatusToDb = { documented: 'DOCUMENTED', operational: 'OPERATIONAL', completed: 'COMPLETED', ongoing: 'ONGOING', 'under construction': 'UNDER_CONSTRUCTION', planned: 'PLANNED', 'regulatory-recorded': 'REGULATORY_RECORDED' } as const;
const locationPrecisionToDb = { state: 'STATE', lga: 'LGA', community: 'COMMUNITY' } as const;
const locationPrecisionFromDb = { STATE: 'state', LGA: 'lga', COMMUNITY: 'community' } as const;
const requestToDb = { Pending: 'PENDING', Accepted: 'ACCEPTED', Rejected: 'REJECTED', Active: 'ACTIVE', Completed: 'COMPLETED', Cancelled: 'CANCELLED' } as const;
const requestFromDb = { PENDING: 'Pending', ACCEPTED: 'Accepted', REJECTED: 'Rejected', ACTIVE: 'Active', COMPLETED: 'Completed', CANCELLED: 'Cancelled' } as const;
const paymentToDb = { Pending: 'PENDING', Submitted: 'SUBMITTED', 'Verification pending': 'VERIFICATION_PENDING', Verified: 'VERIFIED', Failed: 'FAILED', Refunded: 'REFUNDED', 'Demo recorded': 'DEMO_RECORDED' } as const;
const paymentFromDb = { PENDING: 'Pending', SUBMITTED: 'Submitted', VERIFICATION_PENDING: 'Verification pending', VERIFIED: 'Verified', FAILED: 'Failed', REFUNDED: 'Refunded', DEMO_RECORDED: 'Demo recorded' } as const;

const iso = (value: Date | string) => value instanceof Date ? value.toISOString() : value;
const jsonArray = (value: unknown): string[] => Array.isArray(value) ? value.map(String) : [];
const providerInclude = { user: true, providerAccount: { select: { id: true, ownerUserId: true } }, serviceAreas: true, evidence: true, services: { include: { plans: true } }, reviews: true } as const;
// Consumer-facing reads can fall back to this pre-evidence/pre-shared-account
// shape while production finishes its additive migrations. Every selected
// column and relation exists in the original application schema.
const legacyProviderSelect = {
  id: true, userId: true, name: true, description: true, category: true, verification: true, regulatoryNote: true,
  residential: true, commercial: true, available: true, stellarPublicKey: true, createdAt: true, updatedAt: true,
  serviceAreas: true, services: { include: { plans: true } }, reviews: true,
} as const;
const requestInclude = {
  consumer: { select: { userId: true, user: { select: { name: true } } } },
  provider: { select: { id: true, name: true, available: true, verification: true, stellarPublicKey: true } },
  plan: true,
} as const;
const paymentInclude = {
  consumer: { select: { userId: true } },
  provider: { select: {
    id: true, userId: true, name: true, category: true, verification: true, regulatoryNote: true,
    residential: true, commercial: true, available: true, stellarPublicKey: true, createdAt: true, updatedAt: true,
    serviceAreas: true,
  } },
  request: { include: { plan: true } }, plan: true, stellar: true, soroban: true,
} as const;
function isMissingAdditiveSchema(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const candidate = error as { code?: unknown; message?: unknown };
  if (candidate.code === 'P2021' || candidate.code === 'P2022') return true;
  return typeof candidate.message === 'string'
    && /(?:relation|table|column) .+ does not exist|unknown (?:table|column)/i.test(candidate.message);
}
// Authentication only needs stable identity/profile fields. Do not include the
// whole ProviderProfile model here: that can select columns from additive
// provider-evidence migrations that are not yet deployed on every database.
const authUserSelect = {
  id: true, name: true, email: true, passwordHash: true, role: true, createdAt: true,
  consumerProfile: { select: { state: true, city: true } },
  providerProfile: { select: { id: true } },
} as const;
const authUserWithoutPasswordSelect = {
  id: true, name: true, email: true, role: true, createdAt: true,
  consumerProfile: { select: { state: true, city: true } },
  providerProfile: { select: { id: true } },
} as const;

function userFromRecord(record: any): User {
  const providerIds = [...new Set([record.providerProfile?.id, ...(record.providerAccount?.profiles ?? []).map((item: any) => item.id)].filter(Boolean))] as string[];
  return {
    id: record.id, name: record.name, email: record.email, role: roleFromDb[record.role as keyof typeof roleFromDb],
    state: record.consumerProfile?.state, city: record.consumerProfile?.city,
    providerId: providerIds[0], ...(providerIds.length ? { providerIds } : {}), createdAt: iso(record.createdAt),
  };
}
function planFromRecord(record: any): Plan {
  return { id: record.id, name: record.name, priceNGN: record.priceNGN, unit: record.unit, billing: record.billing, description: record.description };
}
function inputServiceAreaRows(areas: ProviderInput['serviceAreas']) {
  return normalizeServiceAreas(areas).flatMap((area) => area.cities.map((city) => ({ state: area.state, city })));
}
function inputEvidenceRows(evidence: ProviderProjectEvidenceInput[] = []) {
  return evidence.map((item) => ({
    state: item.state,
    community: item.community || null,
    lga: item.lga || null,
    projectName: item.projectName || null,
    projectStatus: projectStatusToDb[(item.projectStatus ?? 'documented') as keyof typeof projectStatusToDb],
    locationPrecision: locationPrecisionToDb[(item.locationPrecision ?? (item.community ? 'community' : item.lga ? 'lga' : 'state')) as keyof typeof locationPrecisionToDb],
    sourceUrl: item.sourceUrl || null,
    evidenceDate: item.evidenceDate ? new Date(item.evidenceDate) : null,
    checkedAt: item.checkedAt ? new Date(item.checkedAt) : new Date(),
    evidenceNote: item.evidenceNote || null,
  }));
}

function providerFromRecord(record: any): Provider {
  const areas = new Map<string, Set<string>>();
  for (const item of record.serviceAreas ?? []) {
    const cities = areas.get(item.state) ?? new Set<string>();
    cities.add(item.city);
    areas.set(item.state, cities);
  }
  const evidence = (record.evidence ?? []).map((item: any) => ({
    id: item.id,
    state: item.state,
    community: item.community ?? undefined,
    lga: item.lga ?? undefined,
    projectName: item.projectName ?? undefined,
    projectStatus: projectStatusFromDb[item.projectStatus as keyof typeof projectStatusFromDb] ?? 'documented',
    locationPrecision: locationPrecisionFromDb[item.locationPrecision as keyof typeof locationPrecisionFromDb] ?? 'community',
    sourceUrl: item.sourceUrl ?? undefined,
    evidenceDate: item.evidenceDate ? iso(item.evidenceDate) : undefined,
    checkedAt: item.checkedAt ? iso(item.checkedAt) : iso(item.createdAt),
    evidenceNote: item.evidenceNote ?? undefined,
    createdAt: iso(item.createdAt),
    updatedAt: iso(item.updatedAt),
  }));
  const services: Service[] = (record.services ?? []).map((service: any) => ({
    id: service.id, name: service.name, description: service.description,
    category: categoryFromDb[service.category as keyof typeof categoryFromDb], residential: service.residential,
    commercial: service.commercial, available: service.available, requirements: jsonArray(service.requirements),
    plans: (service.plans ?? []).map(planFromRecord),
  }));
  const reviews: Review[] = (record.reviews ?? []).map((review: any) => ({ id: review.id, providerId: review.providerId, author: review.author, rating: review.rating, comment: review.comment, createdAt: iso(review.createdAt), demo: isDemoReviewRecord(review) }));
  const plans = services.flatMap((service) => service.plans);
  return {
    id: record.id, userId: record.userId ?? record.providerAccount?.ownerUserId ?? '', name: record.name, description: record.description,
    category: categoryFromDb[record.category as keyof typeof categoryFromDb],
    contactPhone: record.contactPhone ?? undefined,
    verification: verificationFromDb[record.verification as keyof typeof verificationFromDb], regulatoryNote: record.regulatoryNote,
    serviceAreas: [...areas.entries()].map(([state, cities]) => ({ state, cities: [...cities] })), evidence, services, plans,
    requirements: [...new Set(services.flatMap((service) => service.requirements))], residential: record.residential,
    commercial: record.commercial, available: record.available, stellarPublicKey: record.stellarPublicKey ?? undefined,
    // Legacy deployments have only stellarPublicKey. A non-empty valid key in
    // that baseline column is treated as a Testnet address because the only
    // authorized write path accepts Testnet and validates the public-key form.
    // This does not prove wallet ownership or distinguish pre-existing values.
    stellarNetwork: record.stellarNetwork ?? (record.stellarPublicKey && isValidStellarAddress(record.stellarPublicKey) ? 'testnet' : undefined),
    stellarWalletVerified: record.stellarWalletVerified ?? Boolean(record.stellarPublicKey && isValidStellarAddress(record.stellarPublicKey)),
    stellarWalletCheckedAt: record.stellarWalletCheckedAt ? iso(record.stellarWalletCheckedAt) : undefined,
    headquartersState: record.headquartersState ?? undefined, headquartersCity: record.headquartersCity ?? undefined,
    headquartersAddress: record.headquartersAddress ?? undefined, headquartersSourceUrl: record.headquartersSourceUrl ?? undefined,
    headquartersCheckedAt: record.headquartersCheckedAt ? iso(record.headquartersCheckedAt) : undefined,
    rating: reviews.length ? Math.round((reviews.reduce((sum, review) => sum + review.rating, 0) / reviews.length) * 10) / 10 : 0,
    reviewCount: reviews.length, demo: isDemoProviderRecord(record), testnetDemo: isTestnetDemoProviderRecord(record),
    sharedAccount: Boolean(record.providerAccountId),
  };
}
function requestFromRecord(record: any): ConnectionRequest {
  return {
    id: record.id, consumerId: record.consumer.userId, consumerName: record.consumer.user.name,
    providerId: record.providerId, providerName: record.provider.name, planId: record.planId, planName: record.plan.name,
    state: record.state, city: record.city, address: record.address, status: requestFromDb[record.status as keyof typeof requestFromDb],
    providerAvailable: record.provider?.available,
    providerVerification: record.provider ? verificationFromDb[record.provider.verification as keyof typeof verificationFromDb] : undefined,
    providerHasConfirmedPrice: Boolean(record.plan && Number.isSafeInteger(record.plan.priceNGN) && record.plan.priceNGN > 0),
    providerStellarConfigured: Boolean(record.provider?.stellarPublicKey && isValidStellarAddress(record.provider.stellarPublicKey)),
    providerStellarWalletValidated: Boolean(record.provider?.stellarNetwork === 'testnet' && record.provider?.stellarWalletVerified
      && record.provider?.stellarWalletCheckedAt && record.provider?.stellarPublicKey && isValidStellarAddress(record.provider.stellarPublicKey)),
    testnetDemo: record.provider ? isTestnetDemoProviderRecord(record.provider) : undefined,
    note: record.note ?? undefined, createdAt: iso(record.createdAt), updatedAt: iso(record.updatedAt),
  };
}
function requestMessageFromRecord(record: any): RequestMessage {
  return {
    id: record.id, requestId: record.requestId, senderId: record.senderUserId,
    senderName: record.sender?.name ?? 'Participant', body: record.body, createdAt: iso(record.createdAt),
  };
}
function sorobanFromRecord(record: any): SorobanRecord | undefined {
  if (!record) return undefined;
  return {
    reference: record.reference, contractId: record.contractId,
    paymentTxHash: record.paymentTxHash ?? undefined, invocationHash: record.invocationHash ?? undefined,
    status: record.status as SorobanPaymentStatus, ledger: record.ledger ?? undefined,
    error: record.error ?? undefined, createdAt: iso(record.createdAt), updatedAt: iso(record.updatedAt),
  };
}
function sorobanInvocationFromRecord(record: any): SorobanInvocation {
  return {
    id: record.id, paymentId: record.paymentId, reference: record.reference, contractId: record.contractId,
    invocationHash: record.invocationHash, paymentTxHash: record.paymentTxHash ?? undefined,
    operator: record.operator, signedXdr: record.signedXdr ?? undefined, networkPassphrase: record.networkPassphrase ?? undefined,
    requestedStatus: record.requestedStatus as SorobanPaymentStatus | undefined,
    status: record.status as SorobanPaymentStatus,
    ledger: record.ledger ?? undefined, error: record.error ?? undefined, createdAt: iso(record.createdAt),
  };
}
function quoteFromRecord(record: any): PaymentQuote {
  return {
    quoteId: record.quoteId, requestId: record.requestId ?? undefined,
    paymentType: record.paymentType === 'direct' ? 'direct' : 'request', planId: record.planId, planName: record.planName,
    consumerId: record.consumerId, consumerProfileId: record.consumerProfileId, providerId: record.providerId,
    source: record.source, destination: record.destination, amountNGN: record.amountNGN,
    ngnPerXlm: record.ngnPerXlm, amountXlm: record.amountXlm,
    networkFee: record.networkFee, networkFeeStroops: record.networkFeeStroops,
    createdAt: iso(record.createdAt), expiresAt: iso(record.expiresAt),
  };
}
function paymentFromRecord(record: any): Payment {
  return {
    id: record.id, requestId: record.requestId ?? undefined,
    planId: record.planId ?? record.request?.planId ?? record.plan?.id,
    planName: record.planName ?? record.request?.plan?.name ?? record.plan?.name,
    paymentType: record.paymentType === 'direct' ? 'direct' : 'request',
    stellarQuoteId: record.stellarQuoteId ?? undefined,
    stellarQuoteCreatedAt: record.stellarQuoteCreatedAt ? iso(record.stellarQuoteCreatedAt) : undefined,
    stellarQuoteExpiresAt: record.stellarQuoteExpiresAt ? iso(record.stellarQuoteExpiresAt) : undefined,
    stellarNgNPerXlm: record.stellarNgNPerXlm ?? undefined,
    stellarQuotedXlm: record.stellarQuotedXlm ?? undefined,
    stellarActualXlm: record.stellarActualXlm ?? undefined,
    stellarNetworkFee: record.stellarNetworkFee ?? undefined,
    stellarNetworkFeeStroops: record.stellarNetworkFeeStroops ?? undefined,
    providerName: record.provider?.name ?? record.providerName,
    providerCategory: record.provider?.category ? categoryFromDb[record.provider.category as keyof typeof categoryFromDb] : undefined,
    providerVerification: record.provider?.verification ? verificationFromDb[record.provider.verification as keyof typeof verificationFromDb] : undefined,
    providerTestnetDemo: record.provider ? isTestnetDemoProviderRecord(record.provider) : undefined,
    providerServiceAreas: record.provider ? providerFromRecord(record.provider).serviceAreas : undefined,
    consumerId: record.consumer.userId, providerId: record.providerId,
    amountNGN: record.amountNGN ?? null, asset: record.asset, amountAsset: record.amountAsset,
    status: paymentFromDb[record.status as keyof typeof paymentFromDb], network: record.network, demo: record.demo,
    stellarTxHash: record.stellar?.txHash, stellarPreparedHash: record.stellarPreparedHash ?? undefined, stellarAccount: record.stellarSource ?? undefined,
    stellarSource: record.stellarSource ?? undefined, stellarDestination: record.stellarDestination ?? undefined,
    stellarMemo: record.stellarMemo ?? undefined, soroban: sorobanFromRecord(record.soroban),
    ledger: record.stellar?.ledger ?? undefined, createdAt: iso(record.createdAt), updatedAt: iso(record.updatedAt),
  };
}

export class PrismaStore implements Store {
  readonly mode = 'postgres' as const;
  constructor(private readonly db: any) {}

  private async ownsSharedProviderListing(userId: string, providerId: string): Promise<boolean> {
    return Boolean(await this.db.providerProfile.findFirst({
      where: { id: providerId, providerAccount: { ownerUserId: userId } }, select: { id: true },
    }));
  }

  private async requestForParticipant(requestId: string, actor: User): Promise<any> {
    const request = await this.db.connectionRequest.findUnique({
      where: { id: requestId },
      select: { id: true, status: true, providerId: true, consumer: { select: { userId: true } }, provider: { select: { userId: true } } },
    });
    if (!request) throw new DomainError('Request not found.', 404);
    let allowed = actor.role === 'consumer' && request.consumer.userId === actor.id;
    if (actor.role === 'provider') {
      allowed = request.provider.userId === actor.id;
      if (!allowed) {
        try { allowed = await this.ownsSharedProviderListing(actor.id, request.providerId); }
        catch (error) { if (!isMissingAdditiveSchema(error)) throw error; }
      }
    }
    if (!allowed) throw new DomainError('You cannot access this request conversation.', 403);
    return request;
  }

  async findUserByEmail(email: string): Promise<AuthUser | undefined> {
    const normalizedEmail = email.trim().toLowerCase();
    const record = await this.db.user.findUnique({ where: { email: normalizedEmail }, select: authUserSelect });
    return record ? { ...userFromRecord(record), passwordHash: record.passwordHash } : undefined;
  }
  async findUserById(userId: string): Promise<User | undefined> {
    const record = await this.db.user.findUnique({ where: { id: userId }, select: authUserWithoutPasswordSelect });
    return record ? userFromRecord(record) : undefined;
  }
  async createUser(input: { name: string; email: string; passwordHash: string; role: Role; state?: string; city?: string; provider?: ProviderInput }): Promise<User> {
    const normalizedEmail = input.email.trim().toLowerCase();
    const providerInput = input.role === 'provider' ? input.provider : undefined;
    const buildUserCreateData = (includeContactPhone: boolean) => {
      let providerProfile: Record<string, unknown> | undefined;
      if (providerInput) {
        // Signup only writes fields used by the registration form and present
        // in the stable application schema. Headquarters, evidence, and wallet
        // metadata are managed elsewhere and may not exist in older databases.
        providerProfile = {
          name: providerInput.name, description: providerInput.description, category: categoryToDb[providerInput.category],
          regulatoryNote: providerInput.regulatoryNote, residential: providerInput.residential, commercial: providerInput.commercial,
          available: providerInput.available, stellarPublicKey: null,
          ...(includeContactPhone && providerInput.contactPhone?.trim() ? { contactPhone: providerInput.contactPhone.trim() } : {}),
          serviceAreas: { create: inputServiceAreaRows(providerInput.serviceAreas) },
        };
      }
      return {
        name: input.name, email: normalizedEmail, passwordHash: input.passwordHash, role: roleToDb[input.role],
        consumerProfile: input.role === 'consumer' ? { create: { state: input.state!, city: input.city! } } : undefined,
        providerProfile: providerProfile ? { create: providerProfile } : undefined,
      };
    };
    const createAccount = (includeContactPhone: boolean) => this.db.$transaction(async (tx: any) => {
      const existing = await tx.user.findUnique({ where: { email: normalizedEmail }, select: { id: true } });
      if (existing) throw new DomainError('An account with this email already exists.', 409);
      const record = await tx.user.create({ data: buildUserCreateData(includeContactPhone), select: { id: true, email: true } });
      if (providerInput) {
        const providerProfile = await tx.providerProfile.findUnique({ where: { userId: record.id }, select: { id: true } });
        if (!providerProfile) throw new Error('The provider profile was not created.');
        await tx.verificationRecord.create({ data: { providerId: providerProfile.id, status: 'PENDING_VERIFICATION', note: 'Awaiting platform document review.', documents: [] } });
      }
      // Keep the post-create read on stable auth fields. A broad profile include
      // can select additive columns that are not deployed in every database.
      const created = await tx.user.findUnique({ where: { id: record.id }, select: authUserWithoutPasswordSelect });
      if (!created) throw new Error('The newly created account could not be loaded.');
      await tx.auditLog.create({ data: { actorId: record.id, action: 'account.registered', detail: `${input.role} account ${record.email}` } });
      return userFromRecord(created);
    });
    const isDuplicateEmail = (error: unknown) => {
      if (!error || typeof error !== 'object') return false;
      const candidate = error as { code?: unknown; meta?: { code?: unknown }; message?: unknown };
      return candidate.code === 'P2002' || candidate.code === '23505' || candidate.meta?.code === '23505'
        || (typeof candidate.message === 'string' && /unique constraint|duplicate key/i.test(candidate.message));
    };
    const createLegacyProviderAccount = async (): Promise<User> => {
      if (!providerInput) throw new Error('Legacy signup fallback is only available for provider profiles.');
      const userId = randomUUID();
      const providerId = randomUUID();
      const timestamp = new Date();
      try {
        await this.db.$transaction(async (tx: any) => {
          const existing = await tx.user.findUnique({ where: { email: normalizedEmail }, select: { id: true } });
          if (existing) throw new DomainError('An account with this email already exists.', 409);
          // Deliberately use only the original production columns discovered in
          // the legacy schema. This avoids requiring unapplied additive wallet,
          // evidence, or chat migrations for a provider's initial signup.
          await tx.$executeRaw`INSERT INTO "User" ("id", "name", "email", "passwordHash", "role", "createdAt")
            VALUES (${userId}, ${input.name}, ${normalizedEmail}, ${input.passwordHash}, CAST(${roleToDb.provider} AS "Role"), ${timestamp})`;
          await tx.$executeRaw`INSERT INTO "ProviderProfile" (
              "id", "userId", "name", "description", "category", "regulatoryNote", "residential", "commercial",
              "available", "stellarPublicKey", "createdAt", "updatedAt"
            ) VALUES (
              ${providerId}, ${userId}, ${providerInput.name}, ${providerInput.description},
              CAST(${categoryToDb[providerInput.category]} AS "ProviderCategory"), ${providerInput.regulatoryNote},
              ${providerInput.residential}, ${providerInput.commercial}, ${providerInput.available}, NULL, ${timestamp}, ${timestamp}
            )`;
          for (const area of inputServiceAreaRows(providerInput.serviceAreas)) {
            await tx.$executeRaw`INSERT INTO "ProviderServiceArea" ("id", "providerId", "state", "city")
              VALUES (${randomUUID()}, ${providerId}, ${area.state}, ${area.city})`;
          }
          await tx.$executeRaw`INSERT INTO "VerificationRecord" (
              "id", "providerId", "status", "note", "documents", "reviewerId", "createdAt", "updatedAt"
            ) VALUES (
              ${randomUUID()}, ${providerId}, CAST('PENDING_VERIFICATION' AS "VerificationStatus"),
              'Awaiting platform document review.', '[]'::jsonb, NULL, ${timestamp}, ${timestamp}
            )`;
          await tx.$executeRaw`INSERT INTO "AuditLog" ("id", "actorId", "action", "detail", "createdAt")
            VALUES (${randomUUID()}, ${userId}, 'account.registered', ${`provider account ${normalizedEmail}`}, ${timestamp})`;
        });
      } catch (error) {
        if (isDuplicateEmail(error)) throw new DomainError('An account with this email already exists.', 409);
        throw error;
      }
      return {
        id: userId, name: input.name, email: normalizedEmail, role: 'provider', providerId, providerIds: [providerId],
        createdAt: timestamp.toISOString(),
      };
    };
    try {
      // The account, pending provider verification record, post-create lookup,
      // and audit record commit together. A downstream failure must not leave
      // an account behind while returning a 500 to the registering user.
      return await createAccount(true);
    } catch (error) {
      if (isDuplicateEmail(error)) throw new DomainError('An account with this email already exists.', 409);
      if (!providerInput || !isMissingAdditiveSchema(error)) throw error;
      if (providerInput.contactPhone?.trim()) {
        try {
          // The optional contact field is additive too; retry the full
          // transaction without it when that column is absent.
          return await createAccount(false);
        } catch (retryError) {
          if (isDuplicateEmail(retryError)) throw new DomainError('An account with this email already exists.', 409);
          if (!isMissingAdditiveSchema(retryError)) throw retryError;
        }
      }
      // Safe compatibility path for production databases that have not yet
      // received newer additive migrations. It keeps all core rows atomic.
      return createLegacyProviderAccount();
    }
  }
  async createFirstAdmin(input: { name: string; email: string; passwordHash: string }): Promise<User> {
    const email = input.email.trim().toLowerCase();
    try {
      return await this.db.$transaction(async (tx: any) => {
        // Serialize setup attempts so concurrent first-admin requests cannot both pass the empty check.
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(706201812241) IS NULL AS lock_acquired`;
        const existing = await tx.user.findFirst({ where: { role: 'ADMIN' }, select: { id: true } });
        if (existing) throw new DomainError('Initial administrator setup has already been completed.', 409);
        const record = await tx.user.create({
          data: { name: input.name, email, passwordHash: input.passwordHash, role: 'ADMIN' },
          select: authUserWithoutPasswordSelect,
        });
        await tx.auditLog.create({ data: { actorId: record.id, action: 'admin.initial_setup_completed', detail: 'Initial administrator account provisioned.' } });
        return userFromRecord(record);
      });
    } catch (error) {
      const candidate = error as { code?: unknown; meta?: { code?: unknown }; message?: unknown };
      if (candidate?.code === 'P2002' || candidate?.code === '23505' || candidate?.meta?.code === '23505'
        || (typeof candidate?.message === 'string' && /unique constraint|duplicate key/i.test(candidate.message))) {
        throw new DomainError('The configured administrator email already has an account. Setup was not repeated.', 409);
      }
      throw error;
    }
  }
  async createProviderOwner(input: { name: string; passwordHash: string }): Promise<User> {
    const ownerEmail = 'nwakoruche192@gmail.com';
    const userId = await this.db.$transaction(async (tx: any) => {
      const account = await tx.providerAccount.findUnique({ where: { ownerEmail } });
      if (!account) throw new DomainError('Shared provider-owner account is not initialized.', 503);
      if (account.ownerUserId || await tx.user.findUnique({ where: { email: ownerEmail } })) {
        throw new DomainError('Shared provider-owner setup has already been completed.', 409);
      }
      const user = await tx.user.create({ data: { name: input.name, email: ownerEmail, passwordHash: input.passwordHash, role: 'PROVIDER' } });
      const claimed = await tx.providerAccount.updateMany({ where: { id: account.id, ownerUserId: null }, data: { ownerUserId: user.id } });
      if (claimed.count !== 1) throw new DomainError('Shared provider-owner setup has already been completed.', 409);
      return user.id as string;
    });
    const user = await this.findUserById(userId);
    if (!user) throw new Error('Provider owner was created but could not be loaded.');
    await this.addAudit(user, 'provider.owner_setup_completed', 'Shared provider account owner login provisioned.');
    return user;
  }
  async listProviderListings(userId: string): Promise<Provider[]> {
    try {
      const records = await this.db.providerProfile.findMany({
        where: { OR: [{ userId }, { providerAccount: { ownerUserId: userId } }] },
        include: providerInclude, orderBy: { name: 'asc' },
      });
      return records.map(providerFromRecord);
    } catch (error) {
      if (!isMissingAdditiveSchema(error)) throw error;
      // A newly registered provider has a direct legacy userId relationship.
      // Shared-account listings require the additive ProviderAccount migration,
      // so never broaden this fallback to unlinked marketplace listings.
      const records = await this.db.providerProfile.findMany({
        where: { userId }, select: legacyProviderSelect, orderBy: { name: 'asc' },
      });
      return records.map(providerFromRecord);
    }
  }
  async beginConsumerWalletLink(input: { userId: string; publicKey: string; adapter?: string; challengeNonce: string; challengeXdr: string; expiresAt: Date }): Promise<void> {
    await this.db.consumerWallet.upsert({
      where: { userId_network_publicKey: { userId: input.userId, network: 'testnet', publicKey: input.publicKey } },
      create: { userId: input.userId, network: 'testnet', publicKey: input.publicKey, adapter: input.adapter ?? null, connected: false, challengeNonce: input.challengeNonce, challengeXdr: input.challengeXdr, challengeExpiresAt: input.expiresAt },
      update: { adapter: input.adapter ?? null, connected: false, challengeNonce: input.challengeNonce, challengeXdr: input.challengeXdr, challengeExpiresAt: input.expiresAt },
    });
  }
  async findConsumerWalletChallenge(userId: string, publicKey: string) {
    const row = await this.db.consumerWallet.findUnique({ where: { userId_network_publicKey: { userId, network: 'testnet', publicKey } } });
    if (!row?.challengeNonce || !row.challengeXdr || !row.challengeExpiresAt || row.challengeExpiresAt <= new Date()) return undefined;
    return { id: row.id, challengeNonce: row.challengeNonce, challengeXdr: row.challengeXdr, challengeExpiresAt: row.challengeExpiresAt };
  }
  async completeConsumerWalletLink(input: { userId: string; publicKey: string; challengeNonce: string }): Promise<ConsumerWalletConnection> {
    const record = await this.db.$transaction(async (tx: any) => {
      const row = await tx.consumerWallet.findUnique({ where: { userId_network_publicKey: { userId: input.userId, network: 'testnet', publicKey: input.publicKey } } });
      if (!row || row.challengeNonce !== input.challengeNonce || !row.challengeExpiresAt || row.challengeExpiresAt <= new Date()) {
        throw new DomainError('Wallet challenge expired or has already been used. Request a new connection challenge.', 409);
      }
      const consumed = await tx.consumerWallet.updateMany({ where: { id: row.id, userId: input.userId, challengeNonce: input.challengeNonce, challengeExpiresAt: { gt: new Date() } }, data: { connected: true, verifiedAt: new Date(), challengeNonce: null, challengeXdr: null, challengeExpiresAt: null } });
      if (consumed.count !== 1) throw new DomainError('Wallet challenge expired or has already been used. Request a new connection challenge.', 409);
      await tx.consumerWallet.updateMany({ where: { userId: input.userId, id: { not: row.id }, connected: true }, data: { connected: false } });
      return tx.consumerWallet.findUnique({ where: { id: row.id } });
    });
    return { id: record.id, publicKey: record.publicKey, network: 'testnet', adapter: record.adapter ?? undefined, connected: record.connected, verifiedAt: record.verifiedAt ? iso(record.verifiedAt) : undefined, createdAt: iso(record.createdAt) };
  }
  async listConsumerWallets(userId: string): Promise<ConsumerWalletConnection[]> {
    const rows = await this.db.consumerWallet.findMany({ where: { userId }, orderBy: { createdAt: 'asc' } });
    return rows.map((row: any) => ({ id: row.id, publicKey: row.publicKey, network: 'testnet', adapter: row.adapter ?? undefined, connected: row.connected, verifiedAt: row.verifiedAt ? iso(row.verifiedAt) : undefined, createdAt: iso(row.createdAt) }));
  }
  async disconnectConsumerWallet(userId: string, walletId: string): Promise<ConsumerWalletConnection> {
    const row = await this.db.consumerWallet.findFirst({ where: { id: walletId, userId } });
    if (!row) throw new DomainError('Wallet not found.', 404);
    const updated = await this.db.consumerWallet.update({ where: { id: walletId }, data: { connected: false, challengeNonce: null, challengeXdr: null, challengeExpiresAt: null } });
    return { id: updated.id, publicKey: updated.publicKey, network: 'testnet', adapter: updated.adapter ?? undefined, connected: false, verifiedAt: updated.verifiedAt ? iso(updated.verifiedAt) : undefined, createdAt: iso(updated.createdAt) };
  }
  async updateUserLocation(userId: string, state: string, city: string): Promise<User> {
    await this.db.consumerProfile.update({ where: { userId }, data: { state, city } });
    return (await this.findUserById(userId))!;
  }
  async listProviders(filters: ProviderFilters = {}): Promise<Provider[]> {
    let records: any[];
    try {
      records = await this.db.providerProfile.findMany({ include: providerInclude, orderBy: { createdAt: 'desc' } });
    } catch (error) {
      if (!isMissingAdditiveSchema(error)) throw error;
      records = await this.db.providerProfile.findMany({ select: legacyProviderSelect, orderBy: { createdAt: 'desc' } });
    }
    let providers: Provider[] = filterProvidersByLocation(records.map((record: any) => providerFromRecord(record)), filters);
    if (filters.category) providers = providers.filter((provider) => provider.category === filters.category);
    if (filters.availability === 'available') providers = providers.filter((provider) => provider.available);
    if (filters.availability === 'unavailable') providers = providers.filter((provider) => !provider.available);
    if (filters.customer === 'residential') providers = providers.filter((provider) => provider.residential);
    if (filters.customer === 'commercial') providers = providers.filter((provider) => provider.commercial);
    if (filters.billing) providers = providers.filter((provider) => provider.plans.some((plan) => plan.billing === filters.billing));
    return providers;
  }
  async getProvider(providerId: string): Promise<Provider | undefined> {
    let record: any;
    try {
      record = await this.db.providerProfile.findUnique({ where: { id: providerId }, include: providerInclude });
    } catch (error) {
      if (!isMissingAdditiveSchema(error)) throw error;
      record = await this.db.providerProfile.findUnique({ where: { id: providerId }, select: legacyProviderSelect });
    }
    return record ? providerFromRecord(record) : undefined;
  }
  async getProviderContactPhone(providerId: string): Promise<string | undefined> {
    try {
      const record = await this.db.providerProfile.findUnique({ where: { id: providerId }, select: { contactPhone: true } });
      return record?.contactPhone?.trim() || undefined;
    } catch (error) {
      if (isMissingAdditiveSchema(error)) return undefined;
      throw error;
    }
  }
  async getProviderByUser(userId: string, providerId?: string): Promise<Provider | undefined> {
    try {
      const record = await this.db.providerProfile.findFirst({
        where: { ...(providerId ? { id: providerId } : {}), OR: [{ userId }, { providerAccount: { ownerUserId: userId } }] },
        include: providerInclude, orderBy: { id: 'asc' },
      });
      return record ? providerFromRecord(record) : undefined;
    } catch (error) {
      if (!isMissingAdditiveSchema(error)) throw error;
      // Without ProviderAccount, only permit the provider's directly owned
      // legacy profile; shared listings cannot be resolved until migration.
      const record = await this.db.providerProfile.findFirst({
        where: { ...(providerId ? { id: providerId } : {}), userId }, select: legacyProviderSelect, orderBy: { id: 'asc' },
      });
      return record ? providerFromRecord(record) : undefined;
    }
  }
  async updateProvider(userId: string, input: ProviderInput, providerId?: string): Promise<Provider> {
    const providerWhere = { ...(providerId ? { id: providerId } : {}), OR: [{ userId }, { providerAccount: { ownerUserId: userId } }] };
    let existing: any;
    let legacyLookup = false;
    try {
      existing = await this.db.providerProfile.findFirst({ where: providerWhere });
    } catch (error) {
      if (!isMissingAdditiveSchema(error)) throw error;
      // Production may still have the original one-owner profile schema. In
      // that shape, resolve only a profile directly linked to this user; never
      // claim a listing through a missing shared-account relation.
      legacyLookup = true;
      existing = await this.db.providerProfile.findFirst({
        where: { ...(providerId ? { id: providerId } : {}), userId }, select: legacyProviderSelect,
      });
    }
    if (!existing) throw new DomainError('Provider profile not found.', 404);
    const baseProfileData = {
      name: input.name, description: input.description, category: categoryToDb[input.category], regulatoryNote: input.regulatoryNote,
      residential: input.residential, commercial: input.commercial, available: existing.providerAccountId ? false : input.available,
    };
    const writeLegacyProfile = async (includeContactPhone: boolean) => {
      await this.db.$transaction(async (tx: any) => {
        // Prisma update() returns every scalar model field by default. On a
        // baseline database that makes even a core-field update SELECT the
        // absent ProviderProfile.providerAccountId column. Use a parameterized
        // SQL UPDATE so the legacy write touches only columns known to exist.
        const updateCount = includeContactPhone && input.contactPhone !== undefined
          ? await tx.$executeRaw`UPDATE "ProviderProfile" SET
              "name" = ${input.name}, "description" = ${input.description},
              "category" = CAST(${categoryToDb[input.category]} AS "ProviderCategory"),
              "regulatoryNote" = ${input.regulatoryNote}, "residential" = ${input.residential},
              "commercial" = ${input.commercial}, "available" = ${existing.providerAccountId ? false : input.available},
              "contactPhone" = ${input.contactPhone.trim() || null}, "updatedAt" = NOW()
            WHERE "id" = ${existing.id}`
          : await tx.$executeRaw`UPDATE "ProviderProfile" SET
              "name" = ${input.name}, "description" = ${input.description},
              "category" = CAST(${categoryToDb[input.category]} AS "ProviderCategory"),
              "regulatoryNote" = ${input.regulatoryNote}, "residential" = ${input.residential},
              "commercial" = ${input.commercial}, "available" = ${existing.providerAccountId ? false : input.available},
              "updatedAt" = NOW()
            WHERE "id" = ${existing.id}`;
        if (updateCount !== 1) throw new DomainError('Provider profile not found or no longer available.', 404);
        await tx.providerServiceArea.deleteMany({ where: { providerId: existing.id } });
        await tx.providerServiceArea.createMany({ data: inputServiceAreaRows(input.serviceAreas).map((row) => ({ ...row, providerId: existing.id })) });
      });
    };
    if (legacyLookup) {
      try { await writeLegacyProfile(true); }
      catch (error) {
        if (!isMissingAdditiveSchema(error) || input.contactPhone === undefined) throw error;
        // Contact phone was added after the baseline profile columns.
        await writeLegacyProfile(false);
      }
    } else {
      const operations = [
        this.db.providerProfile.update({ where: { id: existing.id }, data: {
          ...baseProfileData,
          ...(input.contactPhone !== undefined ? { contactPhone: input.contactPhone.trim() || null } : {}),
          headquartersState: input.headquartersState || null, headquartersCity: input.headquartersCity || null,
          headquartersAddress: input.headquartersAddress || null, headquartersSourceUrl: input.headquartersSourceUrl || null,
          headquartersCheckedAt: input.headquartersCheckedAt ? new Date(input.headquartersCheckedAt) : null,
        } }),
        this.db.providerServiceArea.deleteMany({ where: { providerId: existing.id } }),
        this.db.providerServiceArea.createMany({ data: inputServiceAreaRows(input.serviceAreas).map((row) => ({ ...row, providerId: existing.id })) }),
      ];
      if (input.evidence !== undefined) {
        operations.push(
          this.db.providerProjectEvidence.deleteMany({ where: { providerId: existing.id } }),
          this.db.providerProjectEvidence.createMany({ data: inputEvidenceRows(input.evidence).map((row) => ({ ...row, providerId: existing.id })) }),
        );
      }
      try { await this.db.$transaction(operations); }
      catch (error) {
        if (!isMissingAdditiveSchema(error)) throw error;
        try { await writeLegacyProfile(true); }
        catch (legacyError) {
          if (!isMissingAdditiveSchema(legacyError) || input.contactPhone === undefined) throw legacyError;
          await writeLegacyProfile(false);
        }
      }
    }
    return (await this.getProvider(existing.id))!;
  }
  async updateProviderWallet(input: { userId?: string; providerId?: string; actor: User; stellarPublicKey?: string; stellarNetwork?: string }): Promise<Provider> {
    if (!['provider', 'admin'].includes(input.actor.role)) throw new DomainError('Only providers or administrators can manage receiving wallets.', 403);
    let record: any;
    if (input.actor.role === 'provider') {
      try {
        record = await this.db.providerProfile.findFirst({
          where: { ...(input.providerId ? { id: input.providerId } : {}), OR: [{ userId: input.actor.id }, { providerAccount: { ownerUserId: input.actor.id } }] },
        });
      } catch (error) {
        if (!isMissingAdditiveSchema(error)) throw error;
        // In the pre-shared-account schema, providers may update only their
        // directly linked profile. Never use the fallback to claim shared rows.
        record = await this.db.providerProfile.findFirst({
          where: { ...(input.providerId ? { id: input.providerId } : {}), userId: input.actor.id },
        });
      }
    } else {
      record = input.providerId ? await this.db.providerProfile.findUnique({ where: { id: input.providerId } })
        : await this.db.providerProfile.findUnique({ where: { userId: input.userId } });
    }
    if (!record) throw new DomainError('Provider profile not found or not owned by this account.', 404);
    if (record.providerAccountId || record.userId == null) throw new DomainError('This listing uses the PowerCircle shared Testnet demonstration receiver; per-listing wallet changes are disabled.', 409);
    const key = (input.stellarPublicKey ?? '').trim();
    if (key && !isValidStellarAddress(key)) throw new DomainError('Enter a valid Stellar public address.', 400);
    if (input.stellarNetwork && input.stellarNetwork !== 'testnet') throw new DomainError('Only Stellar Testnet receiving wallets are supported.', 400);
    const checkedAt = new Date();
    let updatedRecord: any;
    try {
      updatedRecord = await this.db.providerProfile.update({ where: { id: record.id }, data: {
        stellarPublicKey: key || null, stellarNetwork: 'testnet', stellarWalletVerified: Boolean(key), stellarWalletCheckedAt: key ? checkedAt : null,
      } });
    } catch (error) {
      if (!isMissingAdditiveSchema(error)) throw error;
      // stellarPublicKey is part of the baseline schema; the validation flags
      // are additive. Prisma update() still selects every model scalar on
      // return, including absent additive columns, so write only the stable
      // columns with parameterized SQL on older databases.
      const changed = await this.db.$executeRaw`UPDATE "ProviderProfile"
        SET "stellarPublicKey" = ${key || null}, "updatedAt" = NOW()
        WHERE "id" = ${record.id}`;
      if (changed !== 1) throw new DomainError('Provider profile not found or no longer available.', 404);
      updatedRecord = { stellarPublicKey: key || null };
    }
    // Do not turn a committed wallet update into an apparent save failure just
    // because the separate audit insert or the richer profile read is
    // unavailable during a partially migrated deployment. Keep the audit
    // failure in server logs (never include the submitted public key).
    try {
      await this.addAudit(input.actor, 'provider.wallet_updated', `${record.id}; ${key ? 'Testnet public key format/network validated' : 'receiving wallet unregistered'}`);
    } catch (error) {
      console.error(`Could not write provider wallet audit entry for ${record.id}`, error);
    }
    try {
      const provider = await this.getProvider(record.id);
      if (provider) return provider;
    } catch (error) {
      console.error(`Could not reload provider ${record.id} after wallet update`, error);
    }
    // The wallet column write has already succeeded. Fall back to the row
    // returned by Prisma so the API can still acknowledge it on legacy schemas.
    return providerFromRecord({
      ...record, ...updatedRecord, stellarPublicKey: key || null,
      stellarNetwork: 'testnet', stellarWalletVerified: Boolean(key),
      stellarWalletCheckedAt: key ? checkedAt : null,
    });
  }
  async createService(userId: string, input: ServiceInput, providerId?: string): Promise<Service> {
    const provider = await this.db.providerProfile.findFirst({ where: { ...(providerId ? { id: providerId } : {}), OR: [{ userId }, { providerAccount: { ownerUserId: userId } }] } });
    if (!provider) throw new DomainError('Provider profile not found.', 404);
    const record = await this.db.electricService.create({ data: { providerId: provider.id, name: input.name, description: input.description, category: categoryToDb[input.category], requirements: input.requirements, residential: input.residential, commercial: input.commercial, available: provider.providerAccountId ? false : input.available } });
    return { id: record.id, name: record.name, description: record.description, category: input.category, residential: record.residential, commercial: record.commercial, available: record.available, requirements: input.requirements, plans: [] };
  }
  async updateService(userId: string, serviceId: string, input: Partial<ServiceInput>): Promise<Service> {
    const service = await this.db.electricService.findFirst({ where: { id: serviceId, provider: { OR: [{ userId }, { providerAccount: { ownerUserId: userId } }] } }, include: { plans: true, provider: true } });
    if (!service) throw new DomainError('Service not found.', 404);
    const record = await this.db.electricService.update({ where: { id: serviceId }, data: {
      ...(input.name !== undefined ? { name: input.name } : {}), ...(input.description !== undefined ? { description: input.description } : {}),
      ...(input.category !== undefined ? { category: categoryToDb[input.category] } : {}), ...(input.requirements !== undefined ? { requirements: input.requirements } : {}),
      ...(input.residential !== undefined ? { residential: input.residential } : {}), ...(input.commercial !== undefined ? { commercial: input.commercial } : {}),
      ...(input.available !== undefined ? { available: service.provider.providerAccountId ? false : input.available } : {}),
    } });
    return { id: record.id, name: record.name, description: record.description, category: input.category ?? categoryFromDb[record.category as keyof typeof categoryFromDb], residential: record.residential, commercial: record.commercial, available: record.available, requirements: jsonArray(record.requirements), plans: service.plans.map(planFromRecord) };
  }
  async createPlan(userId: string, serviceId: string, input: PlanInput): Promise<Plan> {
    const service = await this.db.electricService.findFirst({ where: { id: serviceId, provider: { OR: [{ userId }, { providerAccount: { ownerUserId: userId } }] } } });
    if (!service) throw new DomainError('Service not found.', 404);
    const record = await this.db.pricingPlan.create({ data: { serviceId, name: input.name, priceNGN: input.priceNGN, unit: input.unit, billing: input.billing, description: input.description } });
    return planFromRecord(record);
  }
  async updatePlan(userId: string, planId: string, input: Partial<PlanInput>): Promise<Plan> {
    const plan = await this.db.pricingPlan.findFirst({ where: { id: planId, service: { provider: { OR: [{ userId }, { providerAccount: { ownerUserId: userId } }] } } } });
    if (!plan) throw new DomainError('Plan not found.', 404);
    const record = await this.db.pricingPlan.update({ where: { id: planId }, data: {
      ...(input.name !== undefined ? { name: input.name } : {}), ...(input.priceNGN !== undefined ? { priceNGN: input.priceNGN } : {}),
      ...(input.unit !== undefined ? { unit: input.unit } : {}), ...(input.billing !== undefined ? { billing: input.billing } : {}),
      ...(input.description !== undefined ? { description: input.description } : {}),
    } });
    return planFromRecord(record);
  }
  async listRequests(user: User): Promise<ConnectionRequest[]> {
    const providerIds = user.providerIds?.length ? user.providerIds : user.providerId ? [user.providerId] : [];
    const where = user.role === 'consumer' ? { consumer: { userId: user.id } }
      : user.role === 'provider' ? providerIds.length ? { providerId: { in: providerIds } }
        : { provider: { providerAccount: { ownerUserId: user.id } } } : {};
    const records = await this.db.connectionRequest.findMany({ where, include: requestInclude, orderBy: { createdAt: 'desc' } });
    return records.map(requestFromRecord);
  }
  async createRequest(input: { consumer: User; providerId: string; planId: string; state: string; city: string; address: string; note?: string }): Promise<ConnectionRequest> {
    if (input.consumer.role !== 'consumer') throw new DomainError('Only consumers can create requests.', 403);
    const provider = await this.db.providerProfile.findUnique({ where: { id: input.providerId }, include: providerInclude });
    if (!provider) throw new DomainError('Provider not found.', 404);
    const listed = providerFromRecord(provider);
    if (!listed.available || listed.verification !== 'Verified (platform)') throw new DomainError('This provider is not available for requests.', 409);
    if (!listed.plans.some((plan) => plan.id === input.planId)) throw new DomainError('Plan not found.', 404);
    if (!listed.services.some((service) => service.available && service.plans.some((plan) => plan.id === input.planId))) throw new DomainError('This service is currently paused.', 409);
    const testnetDemo = isTestnetDemoProviderRecord(listed);
    if (!canUseListedCoverage(listed, input.state, input.city)) throw new DomainError('This provider does not list declared service coverage for the selected location.', 409);
    const consumer = await this.db.consumerProfile.findUnique({ where: { userId: input.consumer.id } });
    if (!consumer) throw new DomainError('Consumer profile not found.', 404);
    const record = await this.db.connectionRequest.create({ data: {
      consumerId: consumer.id, providerId: provider.id, planId: input.planId, state: input.state, city: input.city, address: input.address,
      status: testnetDemo ? 'ACTIVE' : 'PENDING',
      note: testnetDemo ? `Platform-owned Testnet demonstration only; no provider review, physical connection, or electricity delivery.${input.note ? ` ${input.note}` : ''}` : input.note,
    } });
    const created = await this.db.connectionRequest.findUnique({ where: { id: record.id }, include: requestInclude });
    await this.addAudit(input.consumer, 'request.created', `${record.id} → ${provider.name}`);
    return requestFromRecord(created);
  }
  async transitionRequest(requestId: string, status: RequestStatus, actor: User): Promise<ConnectionRequest> {
    const record = await this.db.connectionRequest.findUnique({ where: { id: requestId }, include: requestInclude });
    if (!record) throw new DomainError('Request not found.', 404);
    const request = requestFromRecord(record);
    if (actor.role === 'provider') {
      const providerIds = actor.providerIds?.length ? actor.providerIds : actor.providerId ? [actor.providerId] : [];
      const authorized = providerIds.length ? providerIds.includes(request.providerId)
        : await this.ownsSharedProviderListing(actor.id, request.providerId);
      if (!authorized) throw new DomainError('You cannot manage this provider request.', 403);
    }
    if (actor.role === 'consumer' && request.consumerId !== actor.id) throw new DomainError('You cannot manage this request.', 403);
    const allowed: Record<RequestStatus, RequestStatus[]> = { Pending: ['Accepted', 'Rejected', 'Cancelled'], Accepted: ['Active', 'Rejected', 'Cancelled', 'Completed'], Rejected: [], Active: ['Completed', 'Cancelled'], Completed: [], Cancelled: [] };
    if (!allowed[request.status].includes(status)) throw new DomainError(`Cannot change request from ${request.status} to ${status}.`, 409);
    if (actor.role === 'consumer' && status !== 'Cancelled') throw new DomainError('Consumers can only cancel their own requests.', 403);
    await this.db.connectionRequest.update({ where: { id: requestId }, data: { status: requestToDb[status] } });
    if (status === 'Active') await this.db.subscription.upsert({ where: { requestId }, update: { status: 'ACTIVE' }, create: { requestId, consumerId: record.consumerId, providerId: record.providerId, planId: record.planId, status: 'ACTIVE' } });
    if (status === 'Completed' || status === 'Cancelled') await this.db.subscription.updateMany({ where: { requestId }, data: { status: 'ENDED', endedAt: new Date() } });
    await this.addAudit(actor, 'request.status_changed', `${requestId} → ${status}`);
    return (await this.listRequests(actor)).find((item) => item.id === requestId) ?? { ...request, status };
  }
  async listRequestMessages(requestId: string, actor: User): Promise<RequestMessage[]> {
    await this.requestForParticipant(requestId, actor);
    try {
      const records = await this.db.connectionMessage.findMany({
        where: { requestId }, include: { sender: { select: { name: true } } }, orderBy: { createdAt: 'asc' },
      });
      return records.map(requestMessageFromRecord);
    } catch (error) {
      if (isMissingAdditiveSchema(error)) throw new DomainError('In-app chat is not enabled until its database update is applied.', 503);
      throw error;
    }
  }
  async sendRequestMessage(input: { requestId: string; actor: User; body: string }): Promise<RequestMessage> {
    const request = await this.requestForParticipant(input.requestId, input.actor);
    if (['REJECTED', 'COMPLETED', 'CANCELLED'].includes(request.status)) throw new DomainError('This request conversation is closed.', 409);
    try {
      const record = await this.db.connectionMessage.create({
        data: { requestId: input.requestId, senderUserId: input.actor.id, body: input.body.trim() },
        include: { sender: { select: { name: true } } },
      });
      return requestMessageFromRecord(record);
    } catch (error) {
      if (isMissingAdditiveSchema(error)) throw new DomainError('In-app chat is not enabled until its database update is applied.', 503);
      throw error;
    }
  }
  async listSubscriptions(user: User): Promise<Subscription[]> {
    const providerIds = user.providerIds?.length ? user.providerIds : user.providerId ? [user.providerId] : [];
    const where = user.role === 'consumer' ? { consumer: { userId: user.id } }
      : user.role === 'provider' ? providerIds.length ? { providerId: { in: providerIds } }
        : { provider: { providerAccount: { ownerUserId: user.id } } } : {};
    const records = await this.db.subscription.findMany({ where, include: { consumer: { include: { user: true } }, plan: true }, orderBy: { startedAt: 'desc' } });
    return records.map((record: any) => ({ id: record.id, requestId: record.requestId, consumerId: record.consumer.userId, providerId: record.providerId, planName: record.plan.name, status: record.status === 'ACTIVE' ? 'Active' : record.status === 'PAUSED' ? 'Paused' : 'Ended', startedAt: iso(record.startedAt) }));
  }
  async updateSubscription(subscriptionId: string, status: Subscription['status'], actor: User): Promise<Subscription> {
    const existing = await this.db.subscription.findUnique({ where: { id: subscriptionId }, include: { consumer: { include: { user: true } }, provider: true, plan: true } });
    if (!existing) throw new DomainError('Subscription not found.', 404);
    if (actor.role === 'consumer') {
      if (existing.consumer.userId !== actor.id) throw new DomainError('You cannot manage this subscription.', 403);
      if (status !== 'Ended') throw new DomainError('Consumers can end their own subscriptions.', 403);
      await this.db.connectionRequest.updateMany({ where: { id: existing.requestId, status: { in: ['ACCEPTED', 'ACTIVE'] } }, data: { status: 'CANCELLED', updatedAt: new Date() } });
    } else {
      if (actor.role === 'provider') {
        const providerIds = actor.providerIds?.length ? actor.providerIds : actor.providerId ? [actor.providerId] : [];
        const authorized = providerIds.length ? providerIds.includes(existing.providerId)
          : await this.ownsSharedProviderListing(actor.id, existing.providerId);
        if (!authorized) throw new DomainError('You cannot manage this subscription.', 403);
      }
      if (!['provider', 'admin'].includes(actor.role)) throw new DomainError('Only consumers, providers or administrators can manage subscriptions.', 403);
    }
    const dbStatus = status === 'Active' ? 'ACTIVE' : status === 'Paused' ? 'PAUSED' : 'ENDED';
    await this.db.subscription.update({ where: { id: subscriptionId }, data: { status: dbStatus, ...(status === 'Ended' ? { endedAt: new Date() } : {}) } });
    const record = await this.db.subscription.findUnique({ where: { id: subscriptionId }, include: { consumer: { include: { user: true } }, provider: true, plan: true } });
    await this.addAudit(actor, 'subscription.status_changed', `${subscriptionId} → ${status}`);
    return { id: record.id, requestId: record.requestId, consumerId: record.consumer.userId, providerId: record.providerId, planName: record.plan.name, status, startedAt: iso(record.startedAt) };
  }
  async listPayments(user: User): Promise<Payment[]> {
    const providerIds = user.providerIds?.length ? user.providerIds : user.providerId ? [user.providerId] : [];
    const where = user.role === 'consumer' ? { consumer: { userId: user.id } }
      : user.role === 'provider' ? providerIds.length ? { providerId: { in: providerIds } }
        : { provider: { providerAccount: { ownerUserId: user.id } } } : {};
    const records = await this.db.payment.findMany({ where, include: paymentInclude, orderBy: { createdAt: 'desc' } });
    return records.map(paymentFromRecord);
  }
  async findPaymentByStellarTxHash(txHash: string): Promise<Payment | undefined> {
    const record = await this.db.payment.findFirst({ where: { stellar: { txHash } }, include: paymentInclude });
    return record ? paymentFromRecord(record) : undefined;
  }
  async findPaymentBySorobanReference(reference: string): Promise<Payment | undefined> {
    const record = await this.db.payment.findFirst({ where: { soroban: { reference } }, include: paymentInclude });
    return record ? paymentFromRecord(record) : undefined;
  }
  async findPaymentBySorobanInvocationHash(invocationHash: string): Promise<Payment | undefined> {
    const invocation = await this.db.sorobanInvocation.findUnique({ where: { invocationHash } });
    if (!invocation) return undefined;
    const record = await this.db.payment.findUnique({ where: { id: invocation.paymentId }, include: paymentInclude });
    return record ? paymentFromRecord(record) : undefined;
  }
  async findPaymentBySorobanPaymentTxHash(paymentTxHash: string): Promise<Payment | undefined> {
    const record = await this.db.payment.findFirst({
      where: { OR: [{ soroban: { paymentTxHash } }, { sorobanInvocations: { some: { paymentTxHash } } }] }, include: paymentInclude,
    });
    return record ? paymentFromRecord(record) : undefined;
  }
  async findSorobanInvocation(paymentId: string, invocationHash: string): Promise<SorobanInvocation | undefined> {
    const record = await this.db.sorobanInvocation.findFirst({ where: { paymentId, invocationHash } });
    return record ? sorobanInvocationFromRecord(record) : undefined;
  }
  async listSorobanInvocations(paymentId: string): Promise<SorobanInvocation[]> {
    const records = await this.db.sorobanInvocation.findMany({ where: { paymentId }, orderBy: { createdAt: 'asc' } });
    return records.map(sorobanInvocationFromRecord);
  }
  async saveSorobanInvocation(input: {
    paymentId: string; reference: string; contractId: string; invocationHash: string;
    paymentTxHash?: string; operator: string; signedXdr?: string; networkPassphrase?: string; requestedStatus?: SorobanPaymentStatus; status?: SorobanPaymentStatus;
    ledger?: number; error?: string;
  }): Promise<SorobanInvocation> {
    const reference = validateSorobanReference(input.reference);
    const invocationHash = validSorobanHash(input.invocationHash, 'invocation hash');
    const paymentTxHash = optionalSorobanHash(input.paymentTxHash, 'payment hash');
    const existing = await this.db.sorobanInvocation.findUnique({ where: { invocationHash } });
    if (existing) throw new DomainError('This Soroban invocation hash is already recorded.', 409);
    const otherReference = await this.db.sorobanPayment.findFirst({ where: { reference, paymentId: { not: input.paymentId } } });
    if (otherReference) throw new DomainError(`This Soroban reference is already attached to payment ${otherReference.paymentId}.`, 409);
    const otherInvocation = await this.db.sorobanInvocation.findFirst({ where: { reference, paymentId: { not: input.paymentId } } });
    if (otherInvocation) throw new DomainError(`This Soroban reference is already attached to payment ${otherInvocation.paymentId}.`, 409);
    if (paymentTxHash) {
      const otherPayment = await this.findPaymentBySorobanPaymentTxHash(paymentTxHash);
      if (otherPayment && otherPayment.id !== input.paymentId) throw new DomainError(`This payment transaction is already attached to payment ${otherPayment.id}.`, 409);
    }
    try {
      const record = await this.db.sorobanInvocation.create({ data: {
        paymentId: input.paymentId, reference, contractId: input.contractId, invocationHash,
        paymentTxHash: paymentTxHash ?? null, operator: input.operator, signedXdr: input.signedXdr ?? null,
        networkPassphrase: input.networkPassphrase ?? null, requestedStatus: input.requestedStatus ?? null, status: input.status ?? 'Pending', ledger: input.ledger ?? null, error: input.error ?? null,
      } });
      return sorobanInvocationFromRecord(record);
    } catch (error: any) {
      if (error?.code === 'P2002') throw new DomainError('This Soroban invocation or payment hash is already recorded.', 409);
      throw error;
    }
  }
  async updateSorobanInvocation(invocationHash: string, input: { status: SorobanPaymentStatus; ledger?: number; error?: string }): Promise<SorobanInvocation> {
    const hash = validSorobanHash(invocationHash, 'invocation hash');
    const current = await this.db.sorobanInvocation.findUnique({ where: { invocationHash: hash } });
    if (!current) throw new DomainError('Soroban invocation not found.', 404);
    assertSorobanInvocationTransition(current.status as SorobanPaymentStatus, input.status);
    const record = await this.db.sorobanInvocation.update({ where: { invocationHash: hash }, data: {
      status: input.status, ledger: input.ledger ?? null, error: input.error ?? null,
    } });
    return sorobanInvocationFromRecord(record);
  }
  async updateSorobanPayment(paymentId: string, input: {
    reference: string; contractId: string; paymentTxHash?: string; invocationHash?: string;
    status: SorobanPaymentStatus; ledger?: number; error?: string;
    expectedStatus?: SorobanPaymentStatus; expectedInvocationHash?: string | null;
  }): Promise<SorobanRecord> {
    const reference = validateSorobanReference(input.reference);
    const paymentTxHash = optionalSorobanHash(input.paymentTxHash, 'payment hash');
    const invocationHash = optionalSorobanHash(input.invocationHash, 'invocation hash');
    const current = await this.db.sorobanPayment.findUnique({ where: { paymentId } });
    if (current) {
      if (input.expectedStatus !== undefined && current.status !== input.expectedStatus) throw new DomainError('The Soroban reference changed while it was being processed. Reconcile before retrying.', 409);
      if (input.expectedInvocationHash !== undefined && current.invocationHash !== (input.expectedInvocationHash ?? null)) throw new DomainError('The latest Soroban invocation changed while it was being processed.', 409);
      if (current.reference !== reference || current.contractId !== input.contractId) throw new DomainError('The Soroban reference or contract is immutable.', 409);
      if (current.paymentTxHash && paymentTxHash && current.paymentTxHash !== paymentTxHash) throw new DomainError('The Horizon payment hash attached to a Soroban reference is immutable.', 409);
      assertSorobanTransition(current.status as SorobanPaymentStatus, input.status, current.invocationHash === invocationHash);
    }
    if (invocationHash) {
      const invocation = await this.db.sorobanInvocation.findUnique({ where: { invocationHash } });
      if (!invocation || invocation.paymentId !== paymentId) throw new DomainError('The latest Soroban invocation does not belong to this payment.', 409);
    }
    if (paymentTxHash) {
      const otherPayment = await this.findPaymentBySorobanPaymentTxHash(paymentTxHash);
      if (otherPayment && otherPayment.id !== paymentId) throw new DomainError(`This payment transaction is already attached to payment ${otherPayment.id}.`, 409);
    }
    try {
      const record = await this.db.sorobanPayment.upsert({
        where: { paymentId },
        update: {
          reference, contractId: input.contractId, paymentTxHash: paymentTxHash ?? current?.paymentTxHash ?? null,
          invocationHash: invocationHash ?? current?.invocationHash ?? null, status: input.status,
          ledger: input.ledger ?? current?.ledger ?? null, error: input.error ?? current?.error ?? null,
        },
        create: {
          paymentId, reference, contractId: input.contractId, paymentTxHash: paymentTxHash ?? null,
          invocationHash: invocationHash ?? null, status: input.status, ledger: input.ledger ?? null, error: input.error ?? null,
        },
      });
      return sorobanFromRecord(record)!;
    } catch (error: any) {
      if (error?.code === 'P2002') throw new DomainError('This Soroban reference or payment hash is already attached to another payment.', 409);
      throw error;
    }
  }
  private async payableRequest(consumer: User, requestId: string, requireWallet = true) {
    if (consumer.role !== 'consumer') throw new DomainError('Only consumers can create payment records.', 403);
    const record = await this.db.connectionRequest.findUnique({ where: { id: requestId }, include: { ...requestInclude, provider: { include: providerInclude } } });
    if (!record || record.consumer.userId !== consumer.id) throw new DomainError('Request not found.', 404);
    if (!['ACCEPTED', 'ACTIVE'].includes(record.status)) throw new DomainError('A request must be accepted before payment.', 409);
    const provider = providerFromRecord(record.provider);
    if (requireWallet) assertProviderPaymentEligibility(provider, false, true);
    else if (!record.provider.available || record.provider.verification !== 'VERIFIED_PLATFORM') {
      throw new DomainError('This provider is not onboarded and verified for payments.', 409);
    }
    assertConfirmedPlanPrice(record.plan);
    return record;
  }
  async createDemoPayment(input: { consumer: User; requestId: string }): Promise<Payment> {
    const record = await this.payableRequest(input.consumer, input.requestId, false);
    const created = await this.db.payment.create({ data: { requestId: record.id, planId: record.planId, planName: record.plan.name, paymentType: 'request', consumerId: record.consumerId, providerId: record.providerId, amountNGN: record.plan.priceNGN, asset: 'DEMO-NGN', amountAsset: `${record.plan.priceNGN} DEMO-NGN`, status: 'DEMO_RECORDED', network: 'demo', demo: true } });
    const payment = await this.db.payment.findUnique({ where: { id: created.id }, include: paymentInclude });
    await this.addAudit(input.consumer, 'payment.demo_recorded', `${created.id}; no blockchain transaction`);
    return paymentFromRecord(payment);
  }
  async createStellarQuote(input: { consumer: User; requestId?: string; providerId?: string; planId?: string; source: string }): Promise<PaymentQuote> {
    if (input.consumer.role !== 'consumer') throw new DomainError('Only consumers can create payment quotes.', 403);
    if (!isValidStellarAddress(input.source)) throw new DomainError('Consumer source is not a valid Stellar public address.', 400);
    let quote: PaymentQuote;
    if (input.requestId) {
      const record = await this.payableRequest(input.consumer, input.requestId);
      const provider = providerFromRecord(record.provider);
      const converted = convertNgNToXlm(record.plan.priceNGN);
      quote = {
        ...converted, requestId: record.id, paymentType: 'request', planId: record.planId, planName: record.plan.name,
        consumerId: input.consumer.id, consumerProfileId: record.consumerId,
        providerId: record.providerId, source: input.source, destination: providerTestnetDestination(provider),
        amountNGN: record.plan.priceNGN,
        networkFee: formatStellarUnits(DEFAULT_NETWORK_FEE_STROOPS), networkFeeStroops: DEFAULT_NETWORK_FEE_STROOPS.toString(),
      };
    } else {
      if (!input.providerId || !input.planId) throw new DomainError('Direct quotations require a provider and selected plan.', 400);
      const providerRecord = await this.db.providerProfile.findUnique({ where: { id: input.providerId }, include: providerInclude });
      if (!providerRecord) throw new DomainError('Provider not found.', 404);
      const provider = providerFromRecord(providerRecord);
      assertProviderPaymentEligibility(provider, true, true);
      const plan = provider.plans.find((item) => item.id === input.planId);
      if (!plan || !provider.services.some((service) => service.available && service.plans.some((item) => item.id === plan.id))) {
        throw new DomainError('The selected plan is not available.', 404);
      }
      assertConfirmedPlanPrice(plan);
      const consumer = await this.db.consumerProfile.findUnique({ where: { userId: input.consumer.id } });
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
    const created = await this.db.paymentQuote.create({ data: {
      quoteId: quote.quoteId, requestId: quote.requestId ?? null, paymentType: quote.paymentType ?? 'request',
      planId: quote.planId, planName: quote.planName,
      consumerId: quote.consumerId, consumerProfileId: quote.consumerProfileId, providerId: quote.providerId,
      source: quote.source, destination: quote.destination, amountNGN: quote.amountNGN,
      ngnPerXlm: quote.ngnPerXlm, amountXlm: quote.amountXlm,
      networkFee: quote.networkFee, networkFeeStroops: quote.networkFeeStroops,
      createdAt: new Date(quote.createdAt), expiresAt: new Date(quote.expiresAt),
    } });
    return quoteFromRecord(created);
  }
  async findStellarQuote(quoteId: string): Promise<PaymentQuote | undefined> {
    const record = await this.db.paymentQuote.findUnique({ where: { quoteId } });
    return record ? quoteFromRecord(record) : undefined;
  }
  async createStellarPayment(input: { consumer: User; requestId: string; source: string; amountAsset: string; quote?: PaymentQuote }): Promise<Payment> {
    const record = await this.payableRequest(input.consumer, input.requestId);
    const provider = providerFromRecord(record.provider);
    const quote = input.quote ? await this.findStellarQuote(input.quote.quoteId) : await this.createStellarQuote(input);
    if (!quote) throw new DomainError('The original quotation could not be found. Prepare a new quote.', 409);
    assertQuoteNotExpired(quote);
    if (quote.paymentType === 'direct' || quote.requestId !== record.id || quote.planId !== record.planId || quote.planName !== record.plan.name || quote.providerId !== record.providerId
      || quote.consumerId !== input.consumer.id || quote.consumerProfileId !== record.consumerId || quote.source !== input.source
      || quote.destination !== providerTestnetDestination(provider) || quote.amountNGN !== record.plan.priceNGN) {
      throw new DomainError('The quote does not match the selected request, plan, consumer, or provider destination.', 409);
    }
    const existing = await this.db.payment.findUnique({ where: { stellarQuoteId: quote.quoteId } });
    if (existing) throw new DomainError('This quote has already been used to prepare a payment.', 409);
    const paymentId = `pay-${randomUUID().replaceAll('-', '').slice(0, 20)}`;
    // Request-linked amounts always come from the backend quote, never the
    // legacy browser amountAsset argument.
    await this.db.payment.create({ data: {
      id: paymentId, requestId: record.id, planId: record.planId, planName: record.plan.name,
      paymentType: 'request', consumerId: record.consumerId, providerId: record.providerId,
      amountNGN: record.plan.priceNGN, asset: 'XLM', amountAsset: quote.amountXlm,
      status: 'PENDING', network: 'testnet', demo: false,
      stellarSource: input.source, stellarDestination: quote.destination, stellarMemo: `PC-${paymentId}`,
      stellarQuoteId: quote.quoteId, stellarQuoteCreatedAt: new Date(quote.createdAt), stellarQuoteExpiresAt: new Date(quote.expiresAt),
      stellarNgNPerXlm: quote.ngnPerXlm, stellarQuotedXlm: quote.amountXlm,
      stellarNetworkFee: quote.networkFee, stellarNetworkFeeStroops: quote.networkFeeStroops,
    } });
    const payment = await this.db.payment.findUnique({ where: { id: paymentId }, include: paymentInclude });
    return paymentFromRecord(payment);
  }
  async createDirectStellarPayment(input: { consumer: User; providerId: string; source: string; amountAsset?: string; planId?: string; quote?: PaymentQuote }): Promise<Payment> {
    if (input.consumer.role !== 'consumer') throw new DomainError('Only consumers can create direct payments.', 403);
    if (!input.quote) {
      const provider = await this.getProvider(input.providerId);
      if (!provider) throw new DomainError('Provider not found.', 404);
      if (!isValidStellarAddress(input.source)) throw new DomainError('Consumer source is not a valid Stellar public address.', 400);
      const amount = normalizeStellarAmount(input.amountAsset ?? '');
      const consumer = await this.db.consumerProfile.findUnique({ where: { userId: input.consumer.id } });
      if (!consumer) throw new DomainError('Consumer profile not found.', 404);
      const paymentId = `pay-${randomUUID().replaceAll('-', '').slice(0, 20)}`;
      await this.db.payment.create({ data: {
        id: paymentId, requestId: null, planId: null, planName: null, paymentType: 'direct',
        consumerId: consumer.id, providerId: provider.id, amountNGN: null, asset: 'XLM', amountAsset: amount,
        status: 'PENDING', network: 'testnet', demo: false,
        stellarSource: input.source, stellarDestination: providerTestnetDestination(provider), stellarMemo: `PC-${paymentId}`,
      } });
      const payment = await this.db.payment.findUnique({ where: { id: paymentId }, include: paymentInclude });
      return paymentFromRecord(payment);
    }
    const quote = await this.findStellarQuote(input.quote.quoteId);
    if (!quote) throw new DomainError('The original quotation could not be found. Prepare a new quote.', 409);
    assertQuoteNotExpired(quote);
    if (quote.paymentType !== 'direct' || quote.requestId) {
      throw new DomainError('A direct payment requires a direct plan quotation without a connection request.', 409);
    }
    const providerRecord = await this.db.providerProfile.findUnique({ where: { id: input.providerId }, include: providerInclude });
    if (!providerRecord) throw new DomainError('Provider not found.', 404);
    const provider = providerFromRecord(providerRecord);
    assertProviderPaymentEligibility(provider, true, true);
    const plan = provider.plans.find((item) => item.id === (input.planId ?? quote.planId));
    if (!plan || plan.id !== quote.planId || !provider.services.some((service) => service.available && service.plans.some((item) => item.id === plan.id))) {
      throw new DomainError('The selected plan is not available.', 404);
    }
    assertConfirmedPlanPrice(plan);
    if (!isValidStellarAddress(input.source)) throw new DomainError('Consumer source is not a valid Stellar public address.', 400);
    const consumer = await this.db.consumerProfile.findUnique({ where: { userId: input.consumer.id } });
    if (!consumer) throw new DomainError('Consumer profile not found.', 404);
    if (quote.consumerId !== input.consumer.id || quote.consumerProfileId !== consumer.id || quote.source !== input.source || quote.providerId !== provider.id
      || quote.destination !== providerTestnetDestination(provider) || quote.planName !== plan.name || quote.amountNGN !== plan.priceNGN) {
      throw new DomainError('The quote does not match the selected plan, consumer, source, or provider destination.', 409);
    }
    if (input.amountAsset && normalizeStellarAmount(input.amountAsset) !== normalizeStellarAmount(quote.amountXlm)) {
      throw new DomainError('The XLM amount does not match the backend quotation.', 409);
    }
    const existing = await this.db.payment.findUnique({ where: { stellarQuoteId: quote.quoteId } });
    if (existing) throw new DomainError('This quote has already been used to prepare a payment.', 409);
    const paymentId = `pay-${randomUUID().replaceAll('-', '').slice(0, 20)}`;
    await this.db.payment.create({ data: {
      id: paymentId, requestId: null, planId: plan.id, planName: plan.name, paymentType: 'direct',
      consumerId: consumer.id, providerId: provider.id, amountNGN: plan.priceNGN,
      asset: 'XLM', amountAsset: quote.amountXlm, status: 'PENDING', network: 'testnet', demo: false,
      stellarSource: input.source, stellarDestination: quote.destination, stellarMemo: `PC-${paymentId}`,
      stellarQuoteId: quote.quoteId, stellarQuoteCreatedAt: new Date(quote.createdAt), stellarQuoteExpiresAt: new Date(quote.expiresAt),
      stellarNgNPerXlm: quote.ngnPerXlm, stellarQuotedXlm: quote.amountXlm,
      stellarNetworkFee: quote.networkFee, stellarNetworkFeeStroops: quote.networkFeeStroops,
    } });
    const payment = await this.db.payment.findUnique({ where: { id: paymentId }, include: paymentInclude });
    return paymentFromRecord(payment);
  }
  async updatePayment(paymentId: string, input: PaymentUpdate): Promise<Payment> {
    const currentRecord = await this.db.payment.findUnique({ where: { id: paymentId }, include: paymentInclude });
    if (!currentRecord) throw new DomainError('Payment not found.', 404);
    const current = paymentFromRecord(currentRecord);
    if (input.expectedStatus !== undefined && current.status !== input.expectedStatus) {
      throw new DomainError('This payment changed while it was being processed. Reload and reconcile it before retrying.', 409);
    }
    const expectedHash = input.expectedTxHash === null ? undefined : input.expectedTxHash;
    if (input.expectedTxHash !== undefined && current.stellarTxHash !== expectedHash) {
      throw new DomainError('This payment transaction hash changed while it was being processed.', 409);
    }
    if (['Verified', 'Failed', 'Refunded'].includes(current.status) && input.status !== current.status) {
      throw new DomainError(`A ${current.status} payment cannot be changed. Create a new payment if a new attempt is required.`, 409);
    }
    const nextHash = input.stellarTxHash ?? current.stellarTxHash;
    if (!canTransitionPayment(current.status, input.status)) {
      throw new DomainError(`Cannot change payment from ${current.status} to ${input.status}.`, 409);
    }
    if (paymentRequiresTransactionHash(input.status) && !nextHash) {
      throw new DomainError(`A ${input.status} payment requires a backend-recorded transaction hash.`, 409);
    }
    if (input.stellarTxHash !== undefined) {
      if (current.stellarTxHash && current.stellarTxHash !== input.stellarTxHash) throw new DomainError('A payment transaction hash is immutable.', 409);
      if (currentRecord.stellar && currentRecord.stellar.txHash !== input.stellarTxHash) throw new DomainError('The stored Stellar transaction hash is immutable.', 409);
      const other = await this.findPaymentByStellarTxHash(input.stellarTxHash);
      if (other && other.id !== paymentId) throw new DomainError(`This transaction is already attached to payment ${other.id}.`, 409);
    }
    if (input.stellarPreparedHash !== undefined && current.stellarPreparedHash && current.stellarPreparedHash !== input.stellarPreparedHash
      && !(current.status === 'Pending' && !current.stellarTxHash)) {
      throw new DomainError('Prepare the payment again instead of replacing its transaction hash.', 409);
    }
    if (input.stellarActualXlm !== undefined) {
      const actual = normalizeStellarAmount(input.stellarActualXlm);
      if (current.stellarQuotedXlm && actual !== normalizeStellarAmount(current.stellarQuotedXlm)) {
        throw new DomainError('The submitted XLM amount cannot differ from the quotation.', 409);
      }
      if (current.stellarActualXlm && current.stellarActualXlm !== actual) throw new DomainError('The actual submitted XLM amount is immutable.', 409);
    }
    if (input.stellarNetworkFeeStroops !== undefined) {
      if (!/^\d+$/.test(input.stellarNetworkFeeStroops)) throw new DomainError('The network fee must be integer stroops.', 400);
      const fee = formatStellarUnits(input.stellarNetworkFeeStroops);
      if (current.stellarNetworkFeeStroops && current.stellarNetworkFeeStroops !== input.stellarNetworkFeeStroops
        && !(current.status === 'Pending' && !current.stellarTxHash)) {
        throw new DomainError('The prepared network fee is immutable.', 409);
      }
      if (input.stellarNetworkFee !== undefined && input.stellarNetworkFee !== fee) throw new DomainError('The network fee XLM and stroop values do not match.', 400);
    }
    try {
      await this.db.$transaction(async (tx: any) => {
        const guard: any = { id: paymentId };
        if (input.expectedStatus !== undefined) guard.status = paymentToDb[input.expectedStatus];
        if (input.expectedTxHash !== undefined) guard.stellar = { is: expectedHash ? { txHash: expectedHash } : null };
        const data: any = { status: paymentToDb[input.status] };
        if (input.stellarPreparedHash !== undefined) data.stellarPreparedHash = input.stellarPreparedHash;
        if (input.stellarActualXlm !== undefined) data.stellarActualXlm = normalizeStellarAmount(input.stellarActualXlm);
        if (input.stellarNetworkFeeStroops !== undefined) {
          data.stellarNetworkFeeStroops = input.stellarNetworkFeeStroops;
          data.stellarNetworkFee = formatStellarUnits(input.stellarNetworkFeeStroops);
        }
        const claimed = await tx.payment.updateMany({ where: guard, data });
        if (claimed.count !== 1) throw new DomainError('This payment changed while it was being processed. Reload before retrying.', 409);
        const txHash = input.stellarTxHash ?? currentRecord.stellar?.txHash;
        if (txHash) {
          const ledger = input.ledger !== undefined ? input.ledger : currentRecord.stellar?.ledger ?? null;
          await tx.stellarTransaction.upsert({
            where: { paymentId },
            update: { txHash, status: paymentToDb[input.status], ledger, network: current.network },
            create: { paymentId, txHash, status: paymentToDb[input.status], ledger, network: current.network },
          });
        } else if (currentRecord.stellar) {
          await tx.stellarTransaction.update({ where: { paymentId }, data: { status: paymentToDb[input.status], ledger: input.ledger ?? currentRecord.stellar.ledger } });
        }
      });
      // Load relations after commit. Including every relation inside the
      // interactive transaction can issue concurrent queries on one pg client.
      const record = await this.db.payment.findUnique({ where: { id: paymentId }, include: paymentInclude });
      await this.addAudit(undefined, 'payment.status_changed', `${paymentId} → ${input.status}${input.stellarTxHash ? ` ${input.stellarTxHash}` : ''}`);
      return paymentFromRecord(record);
    } catch (error: any) {
      if (error instanceof DomainError) throw error;
      if (error?.code === 'P2002') throw new DomainError('This Stellar transaction or payment reference is already attached to another payment.', 409);
      throw error;
    }
  }
  async listReviews(providerId: string): Promise<Review[]> {
    const records = await this.db.customerReview.findMany({ where: { providerId }, orderBy: { createdAt: 'desc' } });
    return records.map((record: any) => ({ id: record.id, providerId: record.providerId, author: record.author, rating: record.rating, comment: record.comment, createdAt: iso(record.createdAt), demo: isDemoReviewRecord(record) }));
  }
  async createReview(input: { consumer: User; providerId: string; rating: number; comment: string }): Promise<Review> {
    if (input.consumer.role !== 'consumer') throw new DomainError('Only consumers can review providers.', 403);
    const provider = await this.db.providerProfile.findUnique({ where: { id: input.providerId } });
    if (!provider) throw new DomainError('Provider not found.', 404);
    if (!provider.available || provider.verification !== 'VERIFIED_PLATFORM') {
      throw new DomainError('Reviews are unavailable until the provider completes onboarding and platform verification.', 409);
    }
    const record = await this.db.customerReview.create({ data: { providerId: input.providerId, author: input.consumer.name, rating: input.rating, comment: input.comment, demo: isDemoProviderRecord(provider) } });
    return { id: record.id, providerId: record.providerId, author: record.author, rating: record.rating, comment: record.comment, createdAt: iso(record.createdAt), demo: record.demo };
  }
  async listComplaints(user: User): Promise<Complaint[]> {
    const provider = user.providerId ? await this.db.providerProfile.findUnique({ where: { id: user.providerId } }) : undefined;
    const where = user.role === 'admin' ? {} : { OR: [{ reporter: user.email }, { target: user.email }, ...(provider ? [{ target: provider.name }] : [])] };
    const records = await this.db.complaint.findMany({ where, orderBy: { createdAt: 'desc' } });
    return records.map((record: any) => ({ id: record.id, reporter: record.reporter, target: record.target, category: record.category, details: record.details, status: record.status === 'OPEN' ? 'Open' : record.status === 'INVESTIGATING' ? 'Investigating' : 'Resolved', createdAt: iso(record.createdAt) }));
  }
  async createComplaint(input: { reporter: string; target: string; category: string; details: string }): Promise<Complaint> {
    const record = await this.db.complaint.create({ data: input });
    return { id: record.id, reporter: record.reporter, target: record.target, category: record.category, details: record.details, status: 'Open', createdAt: iso(record.createdAt) };
  }
  async updateComplaint(complaintId: string, status: Complaint['status'], actor: User): Promise<Complaint> {
    if (actor.role !== 'admin') throw new DomainError('Only administrators can update complaints.', 403);
    const dbStatus = status === 'Open' ? 'OPEN' : status === 'Investigating' ? 'INVESTIGATING' : 'RESOLVED';
    const record = await this.db.complaint.update({ where: { id: complaintId }, data: { status: dbStatus } });
    await this.addAudit(actor, 'complaint.updated', `${complaintId} → ${status}`);
    return { id: record.id, reporter: record.reporter, target: record.target, category: record.category, details: record.details, status, createdAt: iso(record.createdAt) };
  }
  async listVerificationRecords(providerId?: string): Promise<VerificationRecord[]> {
    const records = await this.db.verificationRecord.findMany({ where: providerId ? { providerId } : {}, include: { reviewer: true }, orderBy: { createdAt: 'desc' } });
    return records.map((record: any) => ({ id: record.id, providerId: record.providerId, status: verificationFromDb[record.status as keyof typeof verificationFromDb], note: record.note, documents: record.documents, reviewer: record.reviewer?.name, demo: isDemoVerificationRecord(record), createdAt: iso(record.createdAt) }));
  }
  async verifyProvider(input: { providerId: string; status: VerificationStatus; note: string; documents: unknown; reviewer: User }): Promise<Provider> {
    if (input.reviewer.role !== 'admin') throw new DomainError('Only administrators can verify providers.', 403);
    if (input.status === 'Verified (platform)' && (!Array.isArray(input.documents) || input.documents.length === 0)) throw new DomainError('Supporting document metadata is required for platform verification.', 400);
    const provider = await this.db.providerProfile.findUnique({ where: { id: input.providerId } });
    if (!provider) throw new DomainError('Provider not found.', 404);
    await this.db.$transaction([
      this.db.providerProfile.update({ where: { id: provider.id }, data: { verification: verificationToDb[input.status] } }),
      this.db.verificationRecord.create({ data: { providerId: provider.id, status: verificationToDb[input.status], note: input.note, documents: input.documents as any, reviewerId: input.reviewer.id } }),
    ]);
    await this.addAudit(input.reviewer, 'provider.verification_changed', `${provider.name} → ${input.status}`);
    return (await this.getProvider(provider.id))!;
  }
  async listAuditLogs(): Promise<AuditEntry[]> {
    const records = await this.db.auditLog.findMany({ include: { actor: true }, orderBy: { createdAt: 'desc' } });
    return records.map((record: any) => ({ id: record.id, actor: record.actor?.name ?? 'System', action: record.action, detail: record.detail, createdAt: iso(record.createdAt) }));
  }
  async addAudit(actor: User | undefined, action: string, detail: string): Promise<void> {
    await this.db.auditLog.create({ data: { actorId: actor?.id, action, detail } });
  }
  async listUsers(role?: Role): Promise<User[]> {
    const records = await this.db.user.findMany({ where: role ? { role: roleToDb[role] } : {}, include: { consumerProfile: true, providerProfile: true }, orderBy: { createdAt: 'desc' } });
    return records.map(userFromRecord);
  }
}
