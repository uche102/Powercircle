import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkLiveNetworks } from './live-network-health.js';

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('live Stellar endpoint probes', () => {
  it('makes read-only Horizon and Soroban RPC requests and reports healthy Testnet endpoints', async () => {
    fetchMock.mockImplementation(async (input, init) => {
      if (String(input) === 'https://horizon.test/') {
        return new Response(JSON.stringify({ network_passphrase: 'Test SDF Network ; September 2015' }), { status: 200 });
      }
      expect(String(input)).toBe('https://rpc.test/');
      expect(init?.method).toBe('POST');
      expect(JSON.parse(String(init?.body))).toMatchObject({ jsonrpc: '2.0', method: 'getHealth' });
      return new Response(JSON.stringify({ jsonrpc: '2.0', id: 'powercircle-health', result: { status: 'healthy' } }), { status: 200 });
    });

    const result = await checkLiveNetworks({
      horizonUrl: 'https://horizon.test/',
      networkPassphrase: 'Test SDF Network ; September 2015',
      sorobanRpcUrl: 'https://rpc.test/',
      sorobanConfigured: true,
      sorobanMissing: [],
    });

    expect(result.ok).toBe(true);
    expect(result.horizon).toMatchObject({ ok: true, httpStatus: 200, networkPassphraseMatch: true });
    expect(result.sorobanRpc).toMatchObject({ ok: true, httpStatus: 200, status: 'healthy' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('does not send an RPC request when Soroban is not configured', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ network_passphrase: 'Test SDF Network ; September 2015' }), { status: 200 }));

    const result = await checkLiveNetworks({
      horizonUrl: 'https://horizon.test/',
      networkPassphrase: 'Test SDF Network ; September 2015',
      sorobanConfigured: false,
      sorobanMissing: ['STELLAR_RPC_URL'],
    });

    expect(result.ok).toBe(false);
    expect(result.horizon.ok).toBe(true);
    expect(result.sorobanRpc).toMatchObject({ ok: false, error: 'not-configured', missing: ['STELLAR_RPC_URL'] });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('reports unreachable endpoints without returning upstream error details', async () => {
    fetchMock.mockRejectedValue(new Error('secret upstream detail'));

    const result = await checkLiveNetworks({
      horizonUrl: 'https://horizon.test/',
      networkPassphrase: 'Test SDF Network ; September 2015',
      sorobanRpcUrl: 'https://rpc.test/',
      sorobanConfigured: true,
      sorobanMissing: [],
    });

    expect(result.ok).toBe(false);
    expect(result.horizon.error).toBe('unreachable');
    expect(result.sorobanRpc.error).toBe('unreachable');
    expect(JSON.stringify(result)).not.toContain('secret upstream detail');
  });
});
