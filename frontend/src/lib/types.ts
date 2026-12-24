export type Role = 'consumer' | 'provider' | 'admin';
export type ProviderCategory = 'Solar' | 'Mini-grid' | 'Independent Power Producer' | 'Commercial & Industrial' | 'Battery-backed';
export type VerificationStatus = 'Not verified' | 'Pending verification' | 'Verified (platform)' | 'Rejected' | 'Suspended';
export type RequestStatus = 'Pending' | 'Accepted' | 'Rejected' | 'Active' | 'Completed' | 'Cancelled';
export type PaymentStatus = 'Pending' | 'Submitted' | 'Verification pending' | 'Verified' | 'Failed' | 'Refunded' | 'Demo recorded';
export type SorobanPaymentStatus = Exclude<PaymentStatus, 'Demo recorded'>;
export type ProjectStatus = 'documented' | 'operational' | 'completed' | 'ongoing' | 'under construction' | 'planned' | 'regulatory-recorded';

export interface SorobanRecord {
  reference: string;
  contractId: string;
  paymentTxHash?: string;
  invocationHash?: string;
  status: SorobanPaymentStatus;
  ledger?: number;
  error?: string;
  createdAt: string;
  updatedAt: string;
}
export interface SorobanInvocationView {
  id: string;
  paymentId: string;
  reference: string;
  contractId: string;
  invocationHash: string;
  paymentTxHash?: string;
  requestedStatus?: SorobanPaymentStatus;
  status: SorobanPaymentStatus;
  ledger?: number;
  error?: string;
  createdAt: string;
}

export interface User { id: string; name: string; email: string; role: Role; state?: string; city?: string; providerId?: string; providerIds?: string[]; createdAt: string; }
export interface ServiceArea { state: string; cities: string[]; }
export interface ProviderProjectEvidence {
  id: string;
  state: string;
  community?: string;
  lga?: string;
  projectName?: string;
  projectStatus: ProjectStatus;
  locationPrecision: 'state' | 'lga' | 'community';
  sourceUrl?: string;
  evidenceDate?: string;
  checkedAt: string;
  evidenceNote?: string;
  createdAt: string;
  updatedAt: string;
}
export interface Plan { id: string; name: string; priceNGN: number; unit: string; billing: 'Monthly' | 'Prepaid' | 'One-time'; description: string; }
export interface Service { id: string; name: string; description: string; category: ProviderCategory; residential: boolean; commercial: boolean; available: boolean; requirements: string[]; plans: Plan[]; }
export interface Provider {
  id: string; userId: string; name: string; description: string; category: ProviderCategory; contactPhone?: string;
  verification: VerificationStatus; regulatoryNote: string;
  serviceAreas: ServiceArea[]; evidence?: ProviderProjectEvidence[]; services: Service[]; plans: Plan[]; requirements: string[];
  residential: boolean; commercial: boolean; available: boolean; stellarPublicKey?: string;
  stellarNetwork?: string; stellarWalletVerified?: boolean; stellarWalletCheckedAt?: string;
  headquartersState?: string; headquartersCity?: string; headquartersAddress?: string;
  headquartersSourceUrl?: string; headquartersCheckedAt?: string;
  paymentEligible?: boolean; paymentEligibilityReason?: string;
  rating: number; reviewCount: number; demo: boolean;
  testnetDemo?: boolean;
  sharedAccount?: boolean;
}
export interface ConnectionRequest {
  id: string; consumerId: string; consumerName: string; providerId: string; providerName: string;
  planId: string; planName: string; state: string; city: string; address: string;
  status: RequestStatus; createdAt: string; updatedAt: string; note?: string;
  providerAvailable?: boolean;
  providerVerification?: VerificationStatus;
  providerHasConfirmedPrice?: boolean;
  providerStellarConfigured?: boolean;
  providerStellarWalletValidated?: boolean;
  testnetDemo?: boolean;
}
export interface Subscription { id: string; requestId: string; consumerId: string; providerId: string; planName: string; status: 'Active' | 'Paused' | 'Ended'; startedAt: string; }
export interface RequestMessage { id: string; requestId: string; senderId: string; senderName: string; body: string; createdAt: string; }
export interface PaymentQuote {
  quoteId: string; requestId?: string; paymentType?: 'request' | 'direct'; planId: string; planName: string;
  consumerId: string; providerId: string; source: string; destination: string;
  amountNGN: number; ngnPerXlm: string; amountXlm: string; quotedXlm?: string;
  networkFee: string; networkFeeStroops: string; createdAt: string; expiresAt: string;
  demonstrationOnly?: boolean;
}
export interface Payment {
  id: string; requestId?: string; planId?: string; planName?: string; paymentType?: 'request' | 'direct'; providerName?: string;
  providerCategory?: ProviderCategory; providerVerification?: VerificationStatus; providerTestnetDemo?: boolean; providerServiceAreas?: ServiceArea[];
  consumerId: string; providerId: string; amountNGN: number | null; asset: string; amountAsset: string;
  status: PaymentStatus; network: string; demo: boolean; stellarTxHash?: string; stellarPreparedHash?: string; stellarAccount?: string;
  stellarSource?: string; stellarDestination?: string; stellarMemo?: string; ledger?: number; createdAt: string; updatedAt?: string;
  stellarQuoteId?: string; stellarQuoteCreatedAt?: string; stellarQuoteExpiresAt?: string;
  stellarNgNPerXlm?: string; stellarNgnEstimate?: string; stellarNgnEstimateRate?: string;
  stellarNgnEstimateRateBasis?: 'saved demo rate' | 'current demo rate'; stellarQuotedXlm?: string; stellarActualXlm?: string;
  stellarNetworkFee?: string; stellarNetworkFeeStroops?: string;
  soroban?: SorobanRecord;
}
export interface Review { id: string; providerId: string; author: string; rating: number; comment: string; createdAt: string; demo: boolean; }
export interface Complaint { id: string; reporter: string; target: string; category: string; details: string; status: 'Open' | 'Investigating' | 'Resolved'; createdAt: string; }
export interface AuditEntry { id: string; actor: string; action: string; detail: string; createdAt: string; }
export interface ProviderVerificationDocument { id: string; name: string; category: string; contentType: 'application/pdf' | 'image/jpeg' | 'image/png'; size: number; storagePath: string; uploadedAt: string; }
export interface VerificationRecord { id: string; providerId: string; status: VerificationStatus; note: string; documents: unknown; reviewer?: string; demo: boolean; createdAt: string; }
export interface VerificationSubmission {
  record: VerificationRecord;
  provider: Pick<Provider, 'id' | 'name' | 'category' | 'verification' | 'regulatoryNote'>;
  owner?: Pick<User, 'name' | 'email'>;
}
export interface NigerianLocation { state: string; cities: string[]; }
export interface DashboardData {
  user: User; provider?: Provider; requests: ConnectionRequest[]; subscriptions: Subscription[]; payments: Payment[];
  stats: { requests: number; activeRequests: number; subscriptions: number; payments: number };
  providers?: Provider[]; users?: User[]; complaints?: Complaint[]; audit?: AuditEntry[]; verificationRecords?: VerificationRecord[];
}
