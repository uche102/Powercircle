export type Role = 'consumer' | 'provider' | 'admin';
export type ProviderCategory = 'Solar' | 'Mini-grid' | 'Independent Power Producer' | 'Commercial & Industrial' | 'Battery-backed';
export type VerificationStatus = 'Not verified' | 'Pending verification' | 'Verified (platform)' | 'Rejected' | 'Suspended';
export type RequestStatus = 'Pending' | 'Accepted' | 'Rejected' | 'Active' | 'Completed' | 'Cancelled';
export type PaymentStatus = 'Pending' | 'Submitted' | 'Verification pending' | 'Verified' | 'Failed' | 'Refunded' | 'Demo recorded';
export type SorobanPaymentStatus = Exclude<PaymentStatus, 'Demo recorded'>;
export type ProjectStatus = 'documented' | 'operational' | 'completed' | 'ongoing' | 'under construction' | 'planned' | 'regulatory-recorded';

/** Current contract reference state. The paymentTxHash is the Horizon payment,
 * not the Soroban invocation hash. */
export interface SorobanRecord {
  reference: string;
  contractId: string;
  paymentTxHash?: string;
  /** Latest invocation hash, retained for display and reconciliation. */
  invocationHash?: string;
  status: SorobanPaymentStatus;
  ledger?: number;
  error?: string;
  createdAt: string;
  updatedAt: string;
}

/** An invocation attempt. Its binding and signedXdr are backend-only and are
 * never included in Payment/API responses; only observed status is updated. */
export interface SorobanInvocation {
  id: string;
  paymentId: string;
  reference: string;
  contractId: string;
  invocationHash: string;
  paymentTxHash?: string;
  operator: string;
  signedXdr?: string;
  networkPassphrase?: string;
  /** Lifecycle value requested when this exact envelope was prepared. */
  requestedStatus?: SorobanPaymentStatus;
  status: SorobanPaymentStatus;
  ledger?: number;
  error?: string;
  createdAt: string;
}

export interface User {
  id: string;
  name: string;
  email: string;
  role: Role;
  state?: string;
  city?: string;
  providerId?: string;
  /** All marketplace listings owned by a shared provider account. */
  providerIds?: string[];
  createdAt: string;
}

export interface ConsumerWalletConnection {
  id: string;
  publicKey: string;
  network: 'testnet';
  adapter?: string;
  connected: boolean;
  verifiedAt?: string;
  createdAt: string;
}
export interface AuthUser extends User { passwordHash: string; }
/** A declared request-coverage location; not project evidence. */
export interface ServiceArea { state: string; cities: string[]; }
export interface ProviderProjectEvidenceInput {
  state: string;
  community?: string;
  lga?: string;
  projectName?: string;
  projectStatus?: ProjectStatus;
  locationPrecision?: 'state' | 'lga' | 'community';
  sourceUrl?: string;
  /** Publication date when supplied by the source. */
  evidenceDate?: string;
  /** Date the source was reviewed; defaults to the write/access date. */
  checkedAt?: string;
  evidenceNote?: string;
}
export interface ProviderProjectEvidence extends ProviderProjectEvidenceInput {
  id: string;
  projectStatus: ProjectStatus;
  locationPrecision: 'state' | 'lga' | 'community';
  checkedAt: string;
  createdAt: string;
  updatedAt: string;
}
export interface Plan {
  id: string;
  name: string;
  priceNGN: number;
  unit: string;
  billing: 'Monthly' | 'Prepaid' | 'One-time';
  description: string;
}
export interface Service {
  id: string;
  name: string;
  description: string;
  category: ProviderCategory;
  residential: boolean;
  commercial: boolean;
  available: boolean;
  requirements: string[];
  plans: Plan[];
}
export interface Provider {
  id: string;
  userId: string;
  name: string;
  description: string;
  category: ProviderCategory;
  /** Optional real provider-entered phone; API exposes it only to signed-in consumers. */
  contactPhone?: string;
  verification: VerificationStatus;
  regulatoryNote: string;
  serviceAreas: ServiceArea[];
  /** Public project/location records; never request coverage by themselves.
   * The API emits an array; the option keeps older local fixtures compatible. */
  evidence?: ProviderProjectEvidence[];
  services: Service[];
  plans: Plan[];
  requirements: string[];
  residential: boolean;
  commercial: boolean;
  available: boolean;
  stellarPublicKey?: string;
  stellarNetwork?: string;
  /** Format/network validation only; never a claim of wallet ownership. */
  stellarWalletVerified?: boolean;
  stellarWalletCheckedAt?: string;
  headquartersState?: string;
  headquartersCity?: string;
  headquartersAddress?: string;
  headquartersSourceUrl?: string;
  headquartersCheckedAt?: string;
  /** API-derived payment summary; distinct from documented project evidence. */
  paymentEligible?: boolean;
  paymentEligibilityReason?: string;
  rating: number;
  reviewCount: number;
  demo: boolean;
  /** Platform-owned Testnet demonstration; not a real-company partnership. */
  testnetDemo?: boolean;
  /** True when this listing uses the single platform-owned shared demo receiver. */
  sharedAccount?: boolean;
}
export interface RequestMessage {
  id: string;
  requestId: string;
  senderId: string;
  senderName: string;
  body: string;
  createdAt: string;
}

export interface ConnectionRequest {
  id: string;
  /** User ID used for ownership checks. */
  consumerId: string;
  consumerName: string;
  providerId: string;
  providerName: string;
  planId: string;
  planName: string;
  state: string;
  city: string;
  address: string;
  status: RequestStatus;
  /** Current provider/payment prerequisites, supplied by the API when available. */
  providerAvailable?: boolean;
  providerVerification?: VerificationStatus;
  providerHasConfirmedPrice?: boolean;
  providerStellarConfigured?: boolean;
  providerStellarWalletValidated?: boolean;
  /** True only for the platform-owned Testnet demonstration request flow. */
  testnetDemo?: boolean;
  createdAt: string;
  updatedAt: string;
  note?: string;
}
export interface Subscription {
  id: string;
  requestId: string;
  /** User ID used for ownership checks. */
  consumerId: string;
  providerId: string;
  planName: string;
  status: 'Active' | 'Paused' | 'Ended';
  startedAt: string;
}
export type PaymentType = 'request' | 'direct';

/** A server-issued, expiring NGN-to-XLM demonstration quotation. */
export interface PaymentQuote {
  quoteId: string;
  /** Null for a direct plan payment; request-linked quotes retain their request. */
  requestId?: string;
  paymentType?: PaymentType;
  planId: string;
  planName: string;
  /** User ID used for ownership checks. */
  consumerId: string;
  /** ConsumerProfile ID retained for the persistent payment relation. */
  consumerProfileId: string;
  providerId: string;
  source: string;
  destination: string;
  amountNGN: number;
  /** Decimal NGN per XLM; stored as text to avoid floating-point arithmetic. */
  ngnPerXlm: string;
  amountXlm: string;
  networkFee: string;
  networkFeeStroops: string;
  createdAt: string;
  expiresAt: string;
}

export interface Payment {
  id: string;
  /** Request-linked payments retain their original request and plan snapshots. */
  requestId?: string;
  planId?: string;
  planName?: string;
  /** Direct payments have no request/plan and no naira-denominated amount. */
  paymentType?: PaymentType;
  /** Exact quotation evidence retained with request-linked payment history. */
  stellarQuoteId?: string;
  stellarQuoteCreatedAt?: string;
  stellarQuoteExpiresAt?: string;
  stellarNgNPerXlm?: string;
  /** Computed history-only equivalent; never an NGN payment or settlement. */
  stellarNgnEstimate?: string;
  stellarNgnEstimateRate?: string;
  stellarNgnEstimateRateBasis?: 'saved demo rate' | 'current demo rate';
  stellarQuotedXlm?: string;
  /** Filled from the signed envelope immediately before submission. */
  stellarActualXlm?: string;
  /** Estimated/actual network fee in XLM and integer stroops. */
  stellarNetworkFee?: string;
  stellarNetworkFeeStroops?: string;
  providerName?: string;
  providerCategory?: ProviderCategory;
  providerVerification?: VerificationStatus;
  providerTestnetDemo?: boolean;
  providerServiceAreas?: ServiceArea[];
  /** API-facing consumer ID is the User ID, not the ConsumerProfile ID. */
  consumerId: string;
  providerId: string;
  amountNGN: number | null;
  asset: string;
  amountAsset: string;
  status: PaymentStatus;
  network: string;
  demo: boolean;
  stellarTxHash?: string;
  /** Hash of the exact unsigned transaction issued by the backend. */
  stellarPreparedHash?: string;
  stellarAccount?: string;
  stellarSource?: string;
  stellarDestination?: string;
  stellarMemo?: string;
  /** Optional Soroban audit state; never a substitute for Horizon evidence. */
  soroban?: SorobanRecord;
  ledger?: number;
  createdAt: string;
  updatedAt?: string;
}
export interface Review {
  id: string;
  providerId: string;
  author: string;
  rating: number;
  comment: string;
  createdAt: string;
  demo: boolean;
}
export interface Complaint {
  id: string;
  reporter: string;
  target: string;
  category: string;
  details: string;
  status: 'Open' | 'Investigating' | 'Resolved';
  createdAt: string;
}
export interface AuditEntry {
  id: string;
  actor: string;
  action: string;
  detail: string;
  createdAt: string;
}
export interface ProviderVerificationDocument {
  id: string;
  name: string;
  category: 'CAC registration' | 'NERC licence or permit' | 'Company identity or authorization' | 'Proof of business address' | 'Other supporting document';
  contentType: 'application/pdf' | 'image/jpeg' | 'image/png';
  size: number;
  storagePath: string;
  uploadedAt: string;
}
export interface VerificationRecord {
  id: string;
  providerId: string;
  status: VerificationStatus;
  note: string;
  documents: unknown;
  reviewer?: string;
  /** Fictional platform demo history, not regulatory or independent verification. */
  demo: boolean;
  createdAt: string;
}

export interface ProviderFilters {
  state?: string;
  evidenceState?: string;
  city?: string;
  lga?: string;
  community?: string;
  projectStatus?: ProjectStatus;
  category?: string;
  availability?: string;
  customer?: string;
  billing?: string;
}

export interface PaymentUpdate {
  status: PaymentStatus;
  stellarTxHash?: string;
  stellarPreparedHash?: string;
  ledger?: number;
  /** Optimistic-concurrency guards used by submission/reconciliation routes. */
  expectedStatus?: PaymentStatus;
  /** null means that the payment must not have a transaction hash yet. */
  expectedTxHash?: string | null;
  /** Server-derived evidence; never accepted from the browser. */
  stellarActualXlm?: string;
  stellarNetworkFee?: string;
  stellarNetworkFeeStroops?: string;
}

export interface Store {
  readonly mode: 'demo' | 'postgres';
  findUserByEmail(email: string): Promise<AuthUser | undefined>;
  findUserById(id: string): Promise<User | undefined>;
  createUser(input: { name: string; email: string; passwordHash: string; role: Role; state?: string; city?: string; provider?: ProviderInput }): Promise<User>;
  createProviderOwner(input: { name: string; passwordHash: string }): Promise<User>;
  listProviderListings(userId: string): Promise<Provider[]>;
  beginConsumerWalletLink(input: { userId: string; publicKey: string; adapter?: string; challengeNonce: string; challengeXdr: string; expiresAt: Date }): Promise<void>;
  findConsumerWalletChallenge(userId: string, publicKey: string): Promise<{ id: string; challengeNonce: string; challengeXdr: string; challengeExpiresAt: Date } | undefined>;
  completeConsumerWalletLink(input: { userId: string; publicKey: string; challengeNonce: string }): Promise<ConsumerWalletConnection>;
  listConsumerWallets(userId: string): Promise<ConsumerWalletConnection[]>;
  disconnectConsumerWallet(userId: string, walletId: string): Promise<ConsumerWalletConnection>;
  updateUserLocation(userId: string, state: string, city: string): Promise<User>;
  listProviders(filters?: ProviderFilters): Promise<Provider[]>;
  getProvider(id: string): Promise<Provider | undefined>;
  getProviderContactPhone(providerId: string): Promise<string | undefined>;
  getProviderByUser(userId: string, providerId?: string): Promise<Provider | undefined>;
  updateProvider(userId: string, input: ProviderInput, providerId?: string): Promise<Provider>;
  updateProviderWallet(input: { userId?: string; providerId?: string; actor: User; stellarPublicKey?: string; stellarNetwork?: string }): Promise<Provider>;
  createService(userId: string, input: ServiceInput, providerId?: string): Promise<Service>;
  updateService(userId: string, serviceId: string, input: Partial<ServiceInput>): Promise<Service>;
  createPlan(userId: string, serviceId: string, input: PlanInput): Promise<Plan>;
  updatePlan(userId: string, planId: string, input: Partial<PlanInput>): Promise<Plan>;
  listRequests(user: User): Promise<ConnectionRequest[]>;
  createRequest(input: { consumer: User; providerId: string; planId: string; state: string; city: string; address: string; note?: string }): Promise<ConnectionRequest>;
  transitionRequest(id: string, status: RequestStatus, actor: User): Promise<ConnectionRequest>;
  listRequestMessages(requestId: string, actor: User): Promise<RequestMessage[]>;
  sendRequestMessage(input: { requestId: string; actor: User; body: string }): Promise<RequestMessage>;
  listSubscriptions(user: User): Promise<Subscription[]>;
  updateSubscription(id: string, status: Subscription['status'], actor: User): Promise<Subscription>;
  listPayments(user: User): Promise<Payment[]>;
  findPaymentByStellarTxHash(txHash: string): Promise<Payment | undefined>;
  findPaymentBySorobanReference(reference: string): Promise<Payment | undefined>;
  findPaymentBySorobanInvocationHash(invocationHash: string): Promise<Payment | undefined>;
  findPaymentBySorobanPaymentTxHash(paymentTxHash: string): Promise<Payment | undefined>;
  findSorobanInvocation(paymentId: string, invocationHash: string): Promise<SorobanInvocation | undefined>;
  listSorobanInvocations(paymentId: string): Promise<SorobanInvocation[]>;
  saveSorobanInvocation(input: {
    paymentId: string; reference: string; contractId: string; invocationHash: string;
    paymentTxHash?: string; operator: string; signedXdr?: string; networkPassphrase?: string; requestedStatus?: SorobanPaymentStatus; status?: SorobanPaymentStatus;
    ledger?: number; error?: string;
  }): Promise<SorobanInvocation>;
  updateSorobanInvocation(invocationHash: string, input: { status: SorobanPaymentStatus; ledger?: number; error?: string }): Promise<SorobanInvocation>;
  updateSorobanPayment(paymentId: string, input: {
    reference: string; contractId: string; paymentTxHash?: string; invocationHash?: string;
    status: SorobanPaymentStatus; ledger?: number; error?: string;
    expectedStatus?: SorobanPaymentStatus; expectedInvocationHash?: string | null;
  }): Promise<SorobanRecord>;
  createDemoPayment(input: { consumer: User; requestId: string }): Promise<Payment>;
  createStellarQuote(input: { consumer: User; requestId?: string; providerId?: string; planId?: string; source: string }): Promise<PaymentQuote>;
  findStellarQuote(quoteId: string): Promise<PaymentQuote | undefined>;
  createStellarPayment(input: { consumer: User; requestId: string; source: string; amountAsset: string; quote?: PaymentQuote }): Promise<Payment>;
  createDirectStellarPayment(input: { consumer: User; providerId: string; source: string; amountAsset?: string; planId?: string; quote?: PaymentQuote }): Promise<Payment>;
  updatePayment(id: string, input: PaymentUpdate): Promise<Payment>;
  listReviews(providerId: string): Promise<Review[]>;
  createReview(input: { consumer: User; providerId: string; rating: number; comment: string }): Promise<Review>;
  listComplaints(user: User): Promise<Complaint[]>;
  createComplaint(input: { reporter: string; target: string; category: string; details: string }): Promise<Complaint>;
  updateComplaint(id: string, status: Complaint['status'], actor: User): Promise<Complaint>;
  listVerificationRecords(providerId?: string): Promise<VerificationRecord[]>;
  submitProviderVerification(input: { providerId: string; documents: ProviderVerificationDocument[] }): Promise<VerificationRecord>;
  verifyProvider(input: { providerId: string; status: VerificationStatus; note: string; documents: unknown; reviewer: User }): Promise<Provider>;
  listAuditLogs(): Promise<AuditEntry[]>;
  addAudit(actor: User | undefined, action: string, detail: string): Promise<void>;
  listUsers(role?: Role): Promise<User[]>;
}

export interface ProviderInput {
  name: string;
  description: string;
  category: ProviderCategory;
  /** Optional provider-entered contact number; no numbers are seeded or invented. */
  contactPhone?: string;
  serviceAreas: ServiceArea[];
  /** Omitted means preserve existing evidence during a profile update. */
  evidence?: ProviderProjectEvidenceInput[];
  residential: boolean;
  commercial: boolean;
  available: boolean;
  regulatoryNote: string;
  headquartersState?: string;
  headquartersCity?: string;
  headquartersAddress?: string;
  headquartersSourceUrl?: string;
  headquartersCheckedAt?: string;
}
export interface ServiceInput {
  name: string;
  description: string;
  category: ProviderCategory;
  residential: boolean;
  commercial: boolean;
  available: boolean;
  requirements: string[];
}
export interface PlanInput {
  name: string;
  priceNGN: number;
  unit: string;
  billing: 'Monthly' | 'Prepaid' | 'One-time';
  description: string;
}
