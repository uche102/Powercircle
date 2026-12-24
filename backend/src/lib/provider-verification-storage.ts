import { DomainError } from './errors.js';

export interface PrivateVerificationStorageConfig {
  supabaseUrl: string;
  serviceRoleKey: string;
  bucket: string;
}

export function privateVerificationStorageConfig(): PrivateVerificationStorageConfig {
  const supabaseUrl = process.env.SUPABASE_URL?.trim().replace(/\/+$/, '');
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  const bucket = process.env.SUPABASE_VERIFICATION_BUCKET?.trim() || 'provider-verification-documents';
  if (!supabaseUrl || !serviceRoleKey) {
    throw new DomainError('Private provider document storage is not configured. Contact PowerCircle support.', 503);
  }
  let parsed: URL;
  try { parsed = new URL(supabaseUrl); } catch { throw new DomainError('Private provider document storage is not configured correctly.', 503); }
  if (parsed.protocol !== 'https:' && parsed.hostname !== 'localhost' && parsed.hostname !== '127.0.0.1') {
    throw new DomainError('Private provider document storage must use HTTPS.', 503);
  }
  if (!/^[a-zA-Z0-9_-]{1,100}$/.test(bucket)) throw new DomainError('Private provider document storage bucket is invalid.', 503);
  return { supabaseUrl, serviceRoleKey, bucket };
}

function objectUrl(config: PrivateVerificationStorageConfig, path: string) {
  const encodedPath = path.split('/').map((segment) => encodeURIComponent(segment)).join('/');
  return `${config.supabaseUrl}/storage/v1/object/${encodeURIComponent(config.bucket)}/${encodedPath}`;
}

function storageHeaders(config: PrivateVerificationStorageConfig, contentType?: string) {
  return {
    apikey: config.serviceRoleKey,
    Authorization: `Bearer ${config.serviceRoleKey}`,
    ...(contentType ? { 'Content-Type': contentType } : {}),
  };
}

export async function uploadPrivateVerificationDocument(path: string, bytes: Buffer, contentType: string): Promise<void> {
  const config = privateVerificationStorageConfig();
  let response: Response;
  try {
    response = await fetch(objectUrl(config, path), {
      method: 'POST',
      headers: { ...storageHeaders(config, contentType), 'x-upsert': 'false', 'cache-control': 'max-age=0' },
      body: bytes as unknown as NonNullable<RequestInit['body']>,
    });
  } catch {
    throw new DomainError('Private document storage could not be reached. Try again later.', 502);
  }
  if (!response.ok) {
    // Do not reflect storage-provider diagnostics or credentials in API errors.
    throw new DomainError(response.status === 409 ? 'This document upload already exists. Start the upload again.' : 'Private document storage rejected the upload. Check that the private bucket is configured.', response.status === 409 ? 409 : 502);
  }
}

export async function assertPrivateVerificationDocumentExists(path: string): Promise<void> {
  const config = privateVerificationStorageConfig();
  let response: Response;
  try {
    response = await fetch(objectUrl(config, path), { method: 'HEAD', headers: storageHeaders(config) });
  } catch {
    throw new DomainError('Private document storage could not be reached. Try again later.', 502);
  }
  if (response.status === 404) throw new DomainError('One or more uploaded documents could not be confirmed in private storage.', 400);
  if (!response.ok) throw new DomainError('Uploaded documents could not be confirmed in private storage.', 502);
}

export async function downloadPrivateVerificationDocument(path: string): Promise<{ bytes: Buffer; contentType: string }> {
  const config = privateVerificationStorageConfig();
  let response: Response;
  try {
    response = await fetch(objectUrl(config, path), { headers: storageHeaders(config) });
  } catch {
    throw new DomainError('Private document storage could not be reached. Try again later.', 502);
  }
  if (response.status === 404) throw new DomainError('Verification document not found.', 404);
  if (!response.ok) throw new DomainError('Private document could not be retrieved.', 502);
  const contentType = response.headers.get('content-type')?.split(';')[0]?.trim();
  if (!contentType || !['application/pdf', 'image/jpeg', 'image/png'].includes(contentType)) {
    throw new DomainError('Stored verification document has an unsupported file type.', 502);
  }
  return { bytes: Buffer.from(await response.arrayBuffer()), contentType };
}
