export type Role = 'consumer' | 'provider' | 'admin';
export type ProviderCategory = 'Solar' | 'Mini-grid' | 'Independent Power Producer' | 'Commercial & Industrial' | 'Battery-backed';
export type VerificationStatus = 'Pending verification' | 'Verified (platform)' | 'Rejected' | 'Suspended';
export type RequestStatus = 'Pending' | 'Accepted' | 'Rejected' | 'Active' | 'Completed' | 'Cancelled';
export type PaymentStatus = 'Pending' | 'Submitted' | 'Verification pending' | 'Verified' | 'Failed' | 'Refunded' | 'Demo recorded';

export interface User {
  id: string;
  name: string;
  email: string;
  role: Role;
  state?: string;
  city?: string;
  providerId?: string;
  createdAt: string;
}
export interface AuthUser extends User { passwordHash: string; }
export interface ServiceArea { state: string; cities: string[]; }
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
  verification: VerificationStatus;
  regulatoryNote: string;
  serviceAreas: ServiceArea[];
  services: Service[];
  plans: Plan[];
  requirements: string[];
  residential: boolean;
  commercial: boolean;
  available: boolean;
  stellarPublicKey?: string;
  rating: number;
  reviewCount: number;
  demo: boolean;
}
export interface ConnectionRequest {
  id: string;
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
  createdAt: string;
  updatedAt: string;
  note?: string;
}
export interface Subscription {
  id: string;
  requestId: string;
  consumerId: string;
  providerId: string;
  planName: string;
  status: 'Active' | 'Paused' | 'Ended';
  startedAt: string;
}
export interface Payment {
  id: string;
  requestId: string;
  /** Immutable snapshots of the request's selected plan. */
  planId: string;
  planName: string;
  consumerId: string;
  providerId: string;
  amountNGN: number;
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
export interface VerificationRecord {
  id: string;
  providerId: string;
  status: VerificationStatus;
  note: string;
  documents: unknown;
  reviewer?: string;
  createdAt: string;
}

export interface ProviderFilters {
  state?: string;
  city?: string;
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
}

export interface Store {
  readonly mode: 'demo' | 'postgres';
  findUserByEmail(email: string): Promise<AuthUser | undefined>;
  findUserById(id: string): Promise<User | undefined>;
  createUser(input: { name: string; email: string; passwordHash: string; role: Role; state?: string; city?: string; provider?: ProviderInput }): Promise<User>;
  updateUserLocation(userId: string, state: string, city: string): Promise<User>;
  listProviders(filters?: ProviderFilters): Promise<Provider[]>;
  getProvider(id: string): Promise<Provider | undefined>;
  getProviderByUser(userId: string): Promise<Provider | undefined>;
  updateProvider(userId: string, input: ProviderInput): Promise<Provider>;
  createService(userId: string, input: ServiceInput): Promise<Service>;
  updateService(userId: string, serviceId: string, input: Partial<ServiceInput>): Promise<Service>;
  createPlan(userId: string, serviceId: string, input: PlanInput): Promise<Plan>;
  updatePlan(userId: string, planId: string, input: Partial<PlanInput>): Promise<Plan>;
  listRequests(user: User): Promise<ConnectionRequest[]>;
  createRequest(input: { consumer: User; providerId: string; planId: string; state: string; city: string; address: string; note?: string }): Promise<ConnectionRequest>;
  transitionRequest(id: string, status: RequestStatus, actor: User): Promise<ConnectionRequest>;
  listSubscriptions(user: User): Promise<Subscription[]>;
  updateSubscription(id: string, status: Subscription['status'], actor: User): Promise<Subscription>;
  listPayments(user: User): Promise<Payment[]>;
  findPaymentByStellarTxHash(txHash: string): Promise<Payment | undefined>;
  createDemoPayment(input: { consumer: User; requestId: string }): Promise<Payment>;
  createStellarPayment(input: { consumer: User; requestId: string; source: string; amountAsset: string }): Promise<Payment>;
  updatePayment(id: string, input: PaymentUpdate): Promise<Payment>;
  listReviews(providerId: string): Promise<Review[]>;
  createReview(input: { consumer: User; providerId: string; rating: number; comment: string }): Promise<Review>;
  listComplaints(user: User): Promise<Complaint[]>;
  createComplaint(input: { reporter: string; target: string; category: string; details: string }): Promise<Complaint>;
  updateComplaint(id: string, status: Complaint['status'], actor: User): Promise<Complaint>;
  listVerificationRecords(providerId?: string): Promise<VerificationRecord[]>;
  verifyProvider(input: { providerId: string; status: VerificationStatus; note: string; documents: unknown; reviewer: User }): Promise<Provider>;
  listAuditLogs(): Promise<AuditEntry[]>;
  addAudit(actor: User | undefined, action: string, detail: string): Promise<void>;
  listUsers(role?: Role): Promise<User[]>;
}

export interface ProviderInput {
  name: string;
  description: string;
  category: ProviderCategory;
  serviceAreas: ServiceArea[];
  residential: boolean;
  commercial: boolean;
  available: boolean;
  regulatoryNote: string;
  stellarPublicKey?: string;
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
