import { z } from 'zod';
import { DomainError } from './errors.js';
import { isValidStellarAddress, normalizeStellarAmount } from './stellar.js';

const stellarAddress = z.string().min(10).max(100).refine(isValidStellarAddress, 'Enter a valid Stellar public address.');
const stellarAmount = z.string().min(1).max(30).refine((value) => {
  try { normalizeStellarAmount(value); return true; } catch { return false; }
}, 'Enter a positive XLM amount with at most seven decimal places and within the network limit.');

export const categorySchema = z.enum(['Solar', 'Mini-grid', 'Independent Power Producer', 'Commercial & Industrial', 'Battery-backed']);
export const projectStatusSchema = z.enum(['documented', 'operational', 'completed', 'ongoing', 'under construction', 'planned', 'regulatory-recorded']);
const optionalEvidenceText = (max: number) => z.string().max(max).optional().or(z.literal(''));
export const providerEvidenceSchema = z.object({
  state: z.string().min(2).max(80),
  community: optionalEvidenceText(160),
  lga: optionalEvidenceText(80),
  projectName: optionalEvidenceText(200),
  projectStatus: projectStatusSchema.optional(),
  locationPrecision: z.enum(['state', 'lga', 'community']).optional(),
  sourceUrl: z.string().url().max(2000).optional().or(z.literal('')),
  evidenceDate: z.string().datetime().optional().or(z.literal('')),
  checkedAt: z.string().datetime().optional().or(z.literal('')),
  evidenceNote: optionalEvidenceText(1000),
});
export const serviceAreaSchema = z.object({
  state: z.string().min(2).max(80),
  cities: z.array(z.string().min(2).max(160)).min(1).max(100),
});
export const providerInputSchema = z.object({
  name: z.string().min(2).max(120), description: z.string().min(10).max(2000), category: categorySchema,
  contactPhone: z.string().trim().max(32).refine((value) => {
    const digits = value.replace(/\D/g, '');
    return !value || (/^[+\d().\s-]+$/.test(value) && digits.length >= 7 && digits.length <= 15);
  }, 'Enter a valid provider-controlled contact number or leave it blank.').optional().or(z.literal('')),
  serviceAreas: z.array(serviceAreaSchema).min(1).max(50),
  evidence: z.array(providerEvidenceSchema).max(200).optional(),
  residential: z.boolean(), commercial: z.boolean(),
  available: z.boolean(), regulatoryNote: z.string().min(10).max(1000),
  headquartersState: optionalEvidenceText(80), headquartersCity: optionalEvidenceText(160), headquartersAddress: optionalEvidenceText(300),
  headquartersSourceUrl: z.string().url().max(2000).optional().or(z.literal('')),
  headquartersCheckedAt: z.string().datetime().optional().or(z.literal('')),
});
export const providerWalletSchema = z.object({
  stellarPublicKey: z.string().max(100).refine((value) => !value || isValidStellarAddress(value), 'Enter a valid Stellar public address or leave it blank to unregister it.'),
  stellarNetwork: z.literal('testnet'),
}).strict();
export const serviceInputSchema = z.object({
  name: z.string().min(2).max(120), description: z.string().min(10).max(2000), category: categorySchema,
  residential: z.boolean(), commercial: z.boolean(), available: z.boolean(), requirements: z.array(z.string().min(2).max(200)).max(30),
});
export const planInputSchema = z.object({
  name: z.string().min(2).max(120), priceNGN: z.number().int().positive().max(100000000), unit: z.string().min(2).max(80),
  billing: z.enum(['Monthly', 'Prepaid', 'One-time']), description: z.string().min(5).max(1000),
});
export const registerSchema = z.object({
  name: z.string().min(2).max(120), email: z.string().email().max(200), password: z.string().min(8).max(200),
  role: z.enum(['consumer', 'provider']), state: z.string().max(80).optional(), city: z.string().max(80).optional(), provider: providerInputSchema.optional(),
}).superRefine((value, ctx) => {
  if (value.role === 'consumer' && (!value.state || !value.city)) ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'State and city are required for consumers.' });
  if (value.role === 'provider' && !value.provider) ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Provider profile details are required.' });
});
export const loginSchema = z.object({ email: z.string().email().max(200), password: z.string().min(1).max(200) });
export const providerOwnerSetupSchema = z.object({ name: z.string().min(2).max(120), password: z.string().min(12).max(200), setupToken: z.string().min(32).max(512) }).strict();
export const consumerWalletChallengeSchema = z.object({ publicKey: stellarAddress, network: z.literal('testnet'), adapter: z.string().min(1).max(40) }).strict();
export const consumerWalletProofSchema = z.object({ publicKey: stellarAddress, signedXdr: z.string().min(1).max(20000) }).strict();
export const requestSchema = z.object({ providerId: z.string().min(1), planId: z.string().min(1), state: z.string().min(2), city: z.string().min(2), address: z.string().min(5).max(300), note: z.string().max(1000).optional() });
export const requestMessageSchema = z.object({ body: z.string().trim().min(1).max(2000) }).strict();
export const statusSchema = z.object({ status: z.enum(['Pending', 'Accepted', 'Rejected', 'Active', 'Completed', 'Cancelled']) });
export const reviewSchema = z.object({ rating: z.number().int().min(1).max(5), comment: z.string().min(3).max(1000) });
export const complaintSchema = z.object({ target: z.string().min(2).max(200), category: z.string().min(2).max(100), details: z.string().min(10).max(2000) });
export const locationSchema = z.object({ state: z.string().min(2).max(80), city: z.string().min(2).max(80) });
export const stellarEstimateSchema = z.object({ amountXlm: stellarAmount }).strict();

export const stellarQuoteSchema = z.object({
  requestId: z.string().min(1).optional(),
  providerId: z.string().min(1).optional(),
  planId: z.string().min(1).optional(),
  source: stellarAddress,
}).strict().superRefine((value, ctx) => {
  if (Boolean(value.requestId) === Boolean(value.providerId)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Provide exactly one of requestId or providerId.' });
  }
  if (value.providerId && !value.planId) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'A direct quotation requires a selected plan.' });
  }
  if (value.requestId && (value.providerId || value.planId)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Request quotations cannot include a direct provider or plan.' });
  }
});
export const stellarPrepareSchema = z.object({
  requestId: z.string().min(1).optional(),
  providerId: z.string().min(1).optional(),
  planId: z.string().min(1).optional(),
  source: stellarAddress,
  // Plan payments are quote-bound; wallet transfers accept a consumer-chosen Testnet XLM amount.
  amountAsset: stellarAmount.optional(),
  quoteId: z.string().min(1).max(100).optional(),
  paymentId: z.string().min(1).optional(),
}).strict().superRefine((value, ctx) => {
  // A destination is never a client-supplied routing field. The backend looks
  // up the selected provider and snapshots its configured public key instead.
  if (Boolean(value.requestId) === Boolean(value.providerId)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Provide exactly one of requestId or providerId.' });
  }
  if (value.providerId && value.planId && !value.quoteId) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'A plan payment requires a backend NGN quotation.' });
  }
  if (value.providerId && !value.planId && (value.quoteId || !value.amountAsset)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'A wallet transfer requires an XLM amount and cannot include a plan quote.' });
  }
  if (value.requestId && value.planId) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Request payments cannot include a direct plan selection.' });
  }
});
export const stellarSubmitSchema = z.object({
  signedXdr: z.string().min(10).max(100000),
  quoteId: z.string().min(1).max(100).optional(),
}).strict();
export const sorobanRecordSchema = z.object({
  status: z.enum(['Pending', 'Submitted', 'Verification pending', 'Verified', 'Failed', 'Refunded']),
});
export const sorobanRetrySchema = z.object({
  invocationHash: z.string().regex(/^[a-fA-F0-9]{64}$/, 'Enter a valid Soroban invocation hash.').optional(),
}).optional();
export const providerVerificationDocumentSchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(2).max(160),
  category: z.enum(['CAC registration', 'NERC licence or permit', 'Company identity or authorization', 'Proof of business address', 'Other supporting document']),
  contentType: z.enum(['application/pdf', 'image/jpeg', 'image/png']),
  size: z.number().int().positive().max(10 * 1024 * 1024),
  storagePath: z.string().min(1).max(400),
  uploadedAt: z.string().datetime(),
}).strict();
export const providerVerificationSubmissionSchema = z.object({
  documents: z.array(providerVerificationDocumentSchema).min(1).max(10),
}).strict();
export const providerVerificationUploadMetadataSchema = z.object({
  name: z.string().trim().min(2).max(160),
  category: z.enum(['CAC registration', 'NERC licence or permit', 'Company identity or authorization', 'Proof of business address', 'Other supporting document']),
}).strict();

export const verificationSchema = z.object({
  status: z.enum(['Pending verification', 'Verified (platform)', 'Rejected', 'Suspended']), note: z.string().min(3).max(1000),
  documents: z.array(z.object({ name: z.string().min(1).max(200), type: z.string().min(1).max(100), reference: z.string().max(500).optional() })).max(20).default([]),
});
export const complaintStatusSchema = z.object({ status: z.enum(['Open', 'Investigating', 'Resolved']) });
export const subscriptionStatusSchema = z.object({ status: z.enum(['Active', 'Paused', 'Ended']) });

export function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) throw new DomainError(result.error.issues.map((issue) => issue.message).join(' '), 400);
  return result.data;
}
