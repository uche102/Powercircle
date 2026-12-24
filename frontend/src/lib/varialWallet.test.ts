import { describe, expect, it, vi } from 'vitest';
import { reconcilePendingStellarPayment, submitSignedStellarPayment, type StellarSubmissionResult } from './stellarPayment';
import type { Payment } from './types';
import {
  connectVarialWallet,
  signVarialTransaction,
  TESTNET_PASSPHRASE,
  type VarialWalletSdk,
} from './varialWallet';

const ADDRESS = 'GCTESTNETPUBLICKEY';
const PUBLIC_PASSPHRASE = 'Public Global Stellar Network ; September 2015';

function makeSdk(overrides: Partial<VarialWalletSdk> = {}): VarialWalletSdk {
  return {
    isConnected: vi.fn().mockResolvedValue({ isConnected: true }),
    getAddress: vi.fn().mockResolvedValue({ address: ADDRESS }),
    requestAccess: vi.fn().mockResolvedValue({ address: ADDRESS }),
    getNetworkDetails: vi.fn().mockResolvedValue({
      network: 'TESTNET',
      networkUrl: 'https://horizon-testnet.stellar.org',
      networkPassphrase: TESTNET_PASSPHRASE,
    }),
    signTransaction: vi.fn().mockResolvedValue({
      signedTxXdr: 'signed-envelope',
      signerAddress: ADDRESS,
    }),
    ...overrides,
  };
}

describe('connectVarialWallet', () => {
  it('checks the extension, retrieves the public key, and accepts Testnet', async () => {
    const sdk = makeSdk();

    await expect(connectVarialWallet(sdk)).resolves.toEqual({
      address: ADDRESS,
      network: 'TESTNET',
      networkPassphrase: TESTNET_PASSPHRASE,
    });
    expect(sdk.isConnected).toHaveBeenCalledOnce();
    expect(sdk.getAddress).toHaveBeenCalledOnce();
    expect(sdk.requestAccess).not.toHaveBeenCalled();
    expect(sdk.getNetworkDetails).toHaveBeenCalledOnce();
  });

  it('requests authorization and retrieves the public key when no address is available', async () => {
    const sdk = makeSdk({
      getAddress: vi.fn().mockResolvedValue({
        address: '',
        error: { code: 4001, message: 'Not authorized.' },
      }),
    });

    await expect(connectVarialWallet(sdk)).resolves.toMatchObject({ address: ADDRESS });
    expect(sdk.requestAccess).toHaveBeenCalledOnce();
  });

  it('rejects when VARIAL is not available without requesting access', async () => {
    const sdk = makeSdk({ isConnected: vi.fn().mockResolvedValue({ isConnected: false }) });

    await expect(connectVarialWallet(sdk)).rejects.toThrow('VARIAL was not detected');
    expect(sdk.requestAccess).not.toHaveBeenCalled();
  });

  it('surfaces an authorization failure', async () => {
    const sdk = makeSdk({
      getAddress: vi.fn().mockResolvedValue({ address: '' }),
      requestAccess: vi.fn().mockResolvedValue({
        address: '',
        error: { code: 4001, message: 'User rejected this request.' },
      }),
    });

    await expect(connectVarialWallet(sdk)).rejects.toThrow('VARIAL access was not granted: User rejected this request.');
    expect(sdk.getNetworkDetails).not.toHaveBeenCalled();
  });

  it.each([
    ['PUBLIC/Mainnet', 'PUBLIC', PUBLIC_PASSPHRASE],
    ['a PUBLIC name with a Testnet passphrase', 'PUBLIC', TESTNET_PASSPHRASE],
    ['a Testnet name with a Mainnet passphrase', 'TESTNET', PUBLIC_PASSPHRASE],
    ['an unexpected network', 'CUSTOM', TESTNET_PASSPHRASE],
  ])('rejects %s', async (_label, network, networkPassphrase) => {
    const sdk = makeSdk({
      getNetworkDetails: vi.fn().mockResolvedValue({
        network,
        networkUrl: 'https://example.invalid',
        networkPassphrase,
      }),
    });

    await expect(connectVarialWallet(sdk)).rejects.toThrow('Mainnet/PUBLIC and unexpected networks are not supported');
  });
});

describe('signVarialTransaction', () => {
  it('uses the installed SDK options and normalizes signedTxXdr to signedXdr', async () => {
    const sdk = makeSdk();

    await expect(signVarialTransaction('unsigned-xdr', {
      address: ADDRESS,
      networkPassphrase: TESTNET_PASSPHRASE,
    }, sdk)).resolves.toEqual({ signedXdr: 'signed-envelope' });
    expect(sdk.signTransaction).toHaveBeenCalledWith('unsigned-xdr', {
      networkPassphrase: TESTNET_PASSPHRASE,
      address: ADDRESS,
    });
  });

  it('rechecks the extension network immediately before signing', async () => {
    const sdk = makeSdk({
      getNetworkDetails: vi.fn().mockResolvedValue({
        network: 'PUBLIC',
        networkUrl: 'https://horizon.stellar.org',
        networkPassphrase: PUBLIC_PASSPHRASE,
      }),
    });

    await expect(signVarialTransaction('unsigned-xdr', {
      address: ADDRESS,
      networkPassphrase: TESTNET_PASSPHRASE,
    }, sdk)).rejects.toThrow('VARIAL must use Stellar Testnet');
    expect(sdk.signTransaction).not.toHaveBeenCalled();
  });

  it('rejects before signing when the current account changed after preparation', async () => {
    const sdk = makeSdk({ getAddress: vi.fn().mockResolvedValue({ address: 'GDIFFERENTWALLET' }) });

    await expect(signVarialTransaction('unsigned-xdr', {
      address: ADDRESS,
      networkPassphrase: TESTNET_PASSPHRASE,
    }, sdk)).rejects.toThrow('VARIAL account changed');
    expect(sdk.signTransaction).not.toHaveBeenCalled();
  });

  it('does not return an envelope if the account changes during signing', async () => {
    let reads = 0;
    const sdk = makeSdk({ getAddress: vi.fn().mockImplementation(async () => ({ address: reads++ === 0 ? ADDRESS : 'GDIFFERENTWALLET' })) });

    await expect(signVarialTransaction('unsigned-xdr', {
      address: ADDRESS,
      networkPassphrase: TESTNET_PASSPHRASE,
    }, sdk)).rejects.toThrow('changed while signing');
    expect(sdk.signTransaction).toHaveBeenCalledOnce();
  });

  it('rejects a signature from a different wallet', async () => {
    const sdk = makeSdk({
      signTransaction: vi.fn().mockResolvedValue({
        signedTxXdr: 'signed-envelope',
        signerAddress: 'GDIFFERENTWALLET',
      }),
    });

    await expect(signVarialTransaction('unsigned-xdr', {
      address: ADDRESS,
      networkPassphrase: TESTNET_PASSPHRASE,
    }, sdk)).rejects.toThrow('different wallet');
  });

  it('rejects SDK signing errors', async () => {
    const sdk = makeSdk({
      signTransaction: vi.fn().mockResolvedValue({
        signedTxXdr: '',
        signerAddress: '',
        error: { code: 4001, message: 'User rejected this request.' },
      }),
    });

    await expect(signVarialTransaction('unsigned-xdr', {
      address: ADDRESS,
      networkPassphrase: TESTNET_PASSPHRASE,
    }, sdk)).rejects.toThrow('VARIAL could not sign the transaction: User rejected this request.');
  });

  it('rejects an empty signed response', async () => {
    const sdk = makeSdk({
      signTransaction: vi.fn().mockResolvedValue({ signedTxXdr: '', signerAddress: ADDRESS }),
    });

    await expect(signVarialTransaction('unsigned-xdr', {
      address: ADDRESS,
      networkPassphrase: TESTNET_PASSPHRASE,
    }, sdk)).rejects.toThrow('VARIAL did not return a signed transaction');
  });

  it('refuses to sign for a non-Testnet passphrase', async () => {
    const sdk = makeSdk();

    await expect(signVarialTransaction('unsigned-xdr', {
      address: ADDRESS,
      networkPassphrase: PUBLIC_PASSPHRASE,
    }, sdk)).rejects.toThrow('Refusing to sign');
    expect(sdk.signTransaction).not.toHaveBeenCalled();
  });
});

describe('submitSignedStellarPayment', () => {
  it('posts the normalized signed XDR to the existing backend endpoint', async () => {
    const response = {
      payment: { id: 'payment-1', status: 'Submitted' },
    } as StellarSubmissionResult;
    const request = vi.fn(async (_path: string, _options?: RequestInit): Promise<StellarSubmissionResult> => response);

    await expect(submitSignedStellarPayment('payment-1', 'signed-envelope', request)).resolves.toBe(response);
    expect(request).toHaveBeenCalledWith('/payments/payment-1/stellar/submit', {
      method: 'POST',
      body: JSON.stringify({ signedXdr: 'signed-envelope' }),
    });
    const body = JSON.parse(request.mock.calls[0][1]?.body as string);
    expect(body).toEqual({ signedXdr: 'signed-envelope' });
    expect(body).not.toHaveProperty('signedTxXdr');
  });

  it('checks Horizon a few times after an uncertain submission and stops on a canonical result', async () => {
    const initial: StellarSubmissionResult = {
      payment: { id: 'payment-1', status: 'Verification pending', stellarTxHash: 'a'.repeat(64) } as Payment,
    };
    const confirmed: StellarSubmissionResult = {
      payment: { id: 'payment-1', status: 'Verified', stellarTxHash: 'a'.repeat(64), ledger: 456 } as Payment,
    };
    const request = vi.fn(async () => confirmed);
    const result = await reconcilePendingStellarPayment(initial, request, { wait: async () => undefined });
    expect(result.payment.status).toBe('Verified');
    expect(request).toHaveBeenCalledWith('/payments/payment-1/stellar/reconcile', { method: 'POST' });
  });

  it('does not submit an empty signature', async () => {
    const request = vi.fn(async (_path: string, _options?: RequestInit): Promise<StellarSubmissionResult> => {
      throw new Error('should not be called');
    });

    await expect(submitSignedStellarPayment('payment-1', '', request)).rejects.toThrow('signed transaction is required');
    expect(request).not.toHaveBeenCalled();
  });
});
