export interface LiveProbe {
  ok: boolean;
  latencyMs?: number;
  httpStatus?: number;
  networkPassphraseMatch?: boolean;
  status?: string;
  missing?: string[];
  error?: 'unreachable' | 'unexpected-response' | 'not-configured';
}

export interface LiveNetworkHealth {
  ok: boolean;
  checkedAt: string;
  horizon: LiveProbe;
  sorobanRpc: LiveProbe;
}

const PROBE_TIMEOUT_MS = 8_000;

async function request(url: string, init?: RequestInit): Promise<Response> {
  return fetch(url, { ...init, signal: AbortSignal.timeout(PROBE_TIMEOUT_MS) });
}

async function probeHorizon(url: string, expectedPassphrase: string): Promise<LiveProbe> {
  const startedAt = Date.now();
  try {
    const response = await request(url, { headers: { accept: 'application/json' } });
    if (!response.ok) return { ok: false, httpStatus: response.status, latencyMs: Date.now() - startedAt, error: 'unexpected-response' };
    const body = await response.json() as { network_passphrase?: unknown };
    const networkPassphraseMatch = body.network_passphrase === expectedPassphrase;
    return {
      ok: networkPassphraseMatch,
      httpStatus: response.status,
      latencyMs: Date.now() - startedAt,
      networkPassphraseMatch,
      ...(networkPassphraseMatch ? {} : { error: 'unexpected-response' as const }),
    };
  } catch {
    return { ok: false, latencyMs: Date.now() - startedAt, error: 'unreachable' };
  }
}

async function probeSorobanRpc(url: string): Promise<LiveProbe> {
  const startedAt = Date.now();
  try {
    const response = await request(url, {
      method: 'POST',
      headers: { accept: 'application/json', 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 'powercircle-health', method: 'getHealth' }),
    });
    if (!response.ok) return { ok: false, httpStatus: response.status, latencyMs: Date.now() - startedAt, error: 'unexpected-response' };
    const body = await response.json() as { id?: unknown; result?: { status?: unknown }; error?: unknown };
    const healthy = body.id === 'powercircle-health' && body.result?.status === 'healthy' && body.error === undefined;
    return {
      ok: healthy,
      httpStatus: response.status,
      latencyMs: Date.now() - startedAt,
      status: typeof body.result?.status === 'string' ? body.result.status : undefined,
      ...(healthy ? {} : { error: 'unexpected-response' as const }),
    };
  } catch {
    return { ok: false, latencyMs: Date.now() - startedAt, error: 'unreachable' };
  }
}

/** Make bounded, read-only requests to the configured Testnet endpoints. */
export async function checkLiveNetworks(input: {
  horizonUrl: string;
  networkPassphrase: string;
  sorobanRpcUrl?: string;
  sorobanConfigured: boolean;
  sorobanMissing: string[];
}): Promise<LiveNetworkHealth> {
  const [horizon, sorobanRpc] = await Promise.all([
    probeHorizon(input.horizonUrl, input.networkPassphrase),
    input.sorobanConfigured && input.sorobanRpcUrl
      ? probeSorobanRpc(input.sorobanRpcUrl)
      : Promise.resolve({ ok: false, error: 'not-configured' as const, missing: input.sorobanMissing }),
  ]);
  return {
    ok: horizon.ok && sorobanRpc.ok,
    checkedAt: new Date().toISOString(),
    horizon,
    sorobanRpc,
  };
}
