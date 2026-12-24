export const TOKEN_KEY = 'powercircle.token';
export const USER_KEY = 'powercircle.user';
export const PROVIDER_LISTING_KEY = 'powercircle.providerListing';

// Same-origin deployments use the Vite proxy or a web-server /api rewrite.
// For a separately hosted API, provide the full base URL including /api.
const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim().replace(/\/+$/, '') || '/api';

export class ApiError extends Error {
  constructor(message: string, public readonly status: number, public readonly referenceId?: string) { super(message); this.name = 'ApiError'; }
}

function authenticatedHeaders(contentType?: string): Headers {
  const headers = new Headers();
  if (contentType) headers.set('Content-Type', contentType);
  const token = localStorage.getItem(TOKEN_KEY);
  if (token) headers.set('Authorization', `Bearer ${token}`);
  const providerListing = localStorage.getItem(PROVIDER_LISTING_KEY);
  if (providerListing) headers.set('X-Provider-Listing', providerListing);
  return headers;
}

export async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = authenticatedHeaders(options.body && !new Headers(options.headers).has('Content-Type') ? 'application/json' : undefined);
  new Headers(options.headers).forEach((value, key) => headers.set(key, value));
  let response: Response;
  try { response = await fetch(`${API_BASE_URL}${path}`, { ...options, headers }); }
  catch { throw new ApiError('The PowerCircle server could not be reached. Please try again.', 0); }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new ApiError(data.error || 'Something went wrong. Please try again.', response.status, data.referenceId);
  return data as T;
}

export async function apiUpload<T>(path: string, file: File, category: string): Promise<T> {
  const headers = authenticatedHeaders(file.type || 'application/octet-stream');
  headers.set('X-Document-Name', encodeURIComponent(file.name));
  headers.set('X-Document-Category', category);
  let response: Response;
  try { response = await fetch(`${API_BASE_URL}${path}`, { method: 'POST', headers, body: file }); }
  catch { throw new ApiError('The PowerCircle server could not be reached. Please try again.', 0); }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new ApiError(data.error || 'The document could not be uploaded.', response.status, data.referenceId);
  return data as T;
}

export async function apiDownload(path: string): Promise<Blob> {
  let response: Response;
  try { response = await fetch(`${API_BASE_URL}${path}`, { headers: authenticatedHeaders() }); }
  catch { throw new ApiError('The PowerCircle server could not be reached. Please try again.', 0); }
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new ApiError(data.error || 'The document could not be downloaded.', response.status, data.referenceId);
  }
  return response.blob();
}

export const json = (value: unknown): RequestInit => ({ method: 'POST', body: JSON.stringify(value) });
export const patch = (value: unknown): RequestInit => ({ method: 'PATCH', body: JSON.stringify(value) });

export function formatNGN(value: number | null | undefined): string {
  if (value === null || value === undefined) return '—';
  return `₦${new Intl.NumberFormat('en-NG', { maximumFractionDigits: 0 }).format(value)}`;
}
export function formatNGNAmount(value: string | null | undefined): string {
  if (!value || !/^\d+(?:\.\d+)?$/.test(value)) return '—';
  const [whole, fractional = '00'] = value.split('.');
  return `₦${new Intl.NumberFormat('en-NG').format(Number(whole))}.${fractional.padEnd(2, '0').slice(0, 2)}`;
}
export function formatDate(value: string): string {
  return new Intl.DateTimeFormat('en-NG', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(value));
}
export function formatDateTime(value: string): string {
  return new Intl.DateTimeFormat('en-NG', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZoneName: 'short' }).format(new Date(value));
}
export function statusTone(status: string): string {
  if (['Verified', 'Verified (platform)', 'Active', 'Accepted', 'Resolved'].includes(status)) return 'bg-emerald-100 text-emerald-800';
  if (['Pending', 'Pending verification', 'Demo recorded', 'Investigating', 'Submitted', 'Verification pending'].includes(status)) return 'bg-amber-100 text-amber-800';
  if (['Rejected', 'Failed', 'Suspended', 'Cancelled'].includes(status)) return 'bg-red-100 text-red-700';
  return 'bg-slate-100 text-slate-700';
}
