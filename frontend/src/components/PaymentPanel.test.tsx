// @vitest-environment jsdom
import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { VarialWalletProvider } from '../lib/varialWalletContext';
import type { ConnectionRequest, Payment, PaymentStatus, Provider } from '../lib/types';
import { PaymentPanel } from './PaymentPanel';

const mocks = vi.hoisted(() => ({
  api: vi.fn(),
  connectVarialWallet: vi.fn(),
  signVarialTransaction: vi.fn(),
}));

vi.mock('../lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/api')>();
  return { ...actual, api: mocks.api };
});

vi.mock('../lib/varialWallet', () => ({
  TESTNET_PASSPHRASE: 'Test SDF Network ; September 2015',
  connectVarialWallet: mocks.connectVarialWallet,
  signVarialTransaction: mocks.signVarialTransaction,
}));

const PASSPHRASE = 'Test SDF Network ; September 2015';
const ADDRESS = 'GCTESTNETPUBLICKEY';
const ADDRESS_B = 'GDSECONDTESTNETPUBLICKEY';
const SHARED_RECEIVER = 'GD2TT34PIOZN25CHPVA2JNU5UKHDTS2SA6T4K6KXJTLPCGBRX347JZB2';
const PROVIDER_WALLET = 'GPPROVIDERCONFIGUREDPUBLICKEY';
const HASH = 'a'.repeat(64);
const EXPLORER_URL = `https://stellar.expert/explorer/testnet/tx/${HASH}`;

const request: ConnectionRequest = {
  id: 'request-1', consumerId: 'consumer-1', consumerName: 'Test Consumer',
  providerId: 'provider-1', providerName: 'Test Provider', planId: 'plan-1', planName: 'Test plan',
  state: 'Enugu', city: 'Enugu', address: 'Test address', status: 'Accepted',
  createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
};

const directProvider: Provider = {
  id: 'provider-1', userId: 'provider-user-1', name: 'Test Provider', description: 'Test provider',
  category: 'Solar', verification: 'Verified (platform)', regulatoryNote: 'Demonstration only',
  serviceAreas: [{ state: 'Enugu', cities: ['Enugu'] }], services: [],
  plans: [{ id: 'plan-1', name: 'Confirmed test plan', priceNGN: 1000, unit: 'per month', billing: 'Monthly', description: 'Confirmed test price' }], requirements: [],
  residential: true, commercial: false, available: true, stellarPublicKey: PROVIDER_WALLET,
  stellarNetwork: 'testnet', stellarWalletVerified: true, stellarWalletCheckedAt: '2026-01-01T00:00:00.000Z', paymentEligible: true,
  rating: 5, reviewCount: 1, demo: true,
};

function payment(status: PaymentStatus): Payment {
  return {
    id: 'payment-1', requestId: request.id, planId: request.planId, planName: request.planName,
    consumerId: request.consumerId, providerId: request.providerId, amountNGN: 1000,
    asset: 'XLM', amountAsset: '1', status, network: 'testnet', demo: false,
    stellarSource: ADDRESS, stellarDestination: SHARED_RECEIVER, stellarMemo: 'PC-payment-1',
    stellarTxHash: ['Submitted', 'Verification pending', 'Verified', 'Failed'].includes(status) ? HASH : undefined,
    createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

const prepared = {
  paymentId: 'payment-1', unsignedXdr: 'unsigned-envelope', txHash: HASH,
  network: 'testnet' as const, networkPassphrase: PASSPHRASE, payment: payment('Pending'),
  source: ADDRESS, destination: SHARED_RECEIVER, asset: 'XLM' as const, amount: '1', memo: 'PC-payment-1',
};

const quotedQuote = {
  quoteId: 'quote-1', requestId: request.id, paymentType: 'request', planId: request.planId, planName: request.planName,
  consumerId: request.consumerId, providerId: request.providerId, source: ADDRESS, destination: SHARED_RECEIVER,
  amountNGN: 1000, ngnPerXlm: '1500.00', amountXlm: '0.6666667', quotedXlm: '0.6666667',
  networkFee: '0.0000100', networkFeeStroops: '100', createdAt: '2026-01-01T00:00:00.000Z',
  expiresAt: '2099-01-01T00:00:00.000Z', demonstrationOnly: true,
};
const quotedPrepared = {
  ...prepared, amount: quotedQuote.amountXlm, amountXlm: quotedQuote.amountXlm,
  quoteId: quotedQuote.quoteId, ngnPerXlm: quotedQuote.ngnPerXlm, expiresAt: quotedQuote.expiresAt,
  networkFee: quotedQuote.networkFee, quote: quotedQuote,
  payment: {
    ...payment('Pending'), amountAsset: quotedQuote.amountXlm, stellarQuoteId: quotedQuote.quoteId,
    stellarQuoteCreatedAt: quotedQuote.createdAt, stellarQuoteExpiresAt: quotedQuote.expiresAt,
    stellarNgNPerXlm: quotedQuote.ngnPerXlm, stellarQuotedXlm: quotedQuote.amountXlm,
    stellarNetworkFee: quotedQuote.networkFee, stellarNetworkFeeStroops: quotedQuote.networkFeeStroops,
  },
};

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  mocks.api.mockReset();
  mocks.connectVarialWallet.mockReset();
  mocks.signVarialTransaction.mockReset();
  mocks.connectVarialWallet.mockResolvedValue({ address: ADDRESS, network: 'TESTNET', networkPassphrase: PASSPHRASE });
  mocks.signVarialTransaction.mockResolvedValue({ signedXdr: 'signed-envelope' });
});

afterEach(async () => {
  await act(async () => { root.unmount(); });
  container.remove();
});

async function render(element: ReactElement) {
  await act(async () => { root.render(element); });
}

function button(text: string): HTMLButtonElement {
  const match = [...container.querySelectorAll('button')].find((item) => item.textContent?.includes(text));
  if (!match) throw new Error(`Button not found: ${text}. Rendered: ${container.textContent}`);
  return match as HTMLButtonElement;
}

async function click(element: Element) {
  await act(async () => {
    if (element instanceof HTMLButtonElement || element instanceof HTMLInputElement) element.click();
    else element.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    // Flush the mocked wallet/API promise chain without any real network call.
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

async function renderPanel(onRefresh = vi.fn()) {
  await render(<VarialWalletProvider><PaymentPanel request={request} onRefresh={onRefresh} /></VarialWalletProvider>);
  return onRefresh;
}

async function connectAndPrepare() {
  await renderPanel();
  await click(button('Connect Wallet'));
  await click(button('Prepare Testnet payment'));
}

async function reviewAndSign() {
  const checkbox = container.querySelector('input[type="checkbox"]');
  if (!checkbox) throw new Error('Review checkbox not found');
  await click(checkbox);
  await click(button('Sign with VARIAL'));
}

describe('PaymentPanel wallet integration', () => {
  it('requires an explicit VARIAL connection and prepares from the connected public address', async () => {
    mocks.api.mockResolvedValue(prepared);
    await renderPanel();

    expect(button('Connect Wallet')).toBeTruthy();
    expect(button('Prepare Testnet payment').disabled).toBe(true);
    expect(mocks.api).not.toHaveBeenCalled();

    await click(button('Connect Wallet'));
    expect(container.textContent).toContain(ADDRESS);
    expect(container.textContent).toContain('Stellar Testnet');
    expect(mocks.api).not.toHaveBeenCalled();

    await click(button('Prepare Testnet payment'));
    expect(mocks.api).toHaveBeenCalledWith('/payments/stellar/prepare', expect.objectContaining({ method: 'POST' }));
    const body = JSON.parse(mocks.api.mock.calls[0][1].body as string);
    expect(body).toEqual({ requestId: request.id, source: ADDRESS });
    expect(body).not.toHaveProperty('destination');
    expect(container.textContent).toContain('Review before signing');
    expect(container.textContent).toContain(SHARED_RECEIVER);
    expect(mocks.signVarialTransaction).not.toHaveBeenCalled();
  });

  it('invalidates a prepared transaction when the wallet account changes', async () => {
    mocks.api.mockResolvedValue(prepared);
    await connectAndPrepare();
    expect(container.textContent).toContain('Review before signing');

    await click(container.querySelector('button[aria-label="Open VARIAL wallet menu"]')!);
    mocks.connectVarialWallet.mockResolvedValue({ address: ADDRESS_B, network: 'TESTNET', networkPassphrase: PASSPHRASE });
    await click(button('Reconnect / switch in VARIAL'));

    expect(button('Prepare Testnet payment')).toBeTruthy();
    expect(container.textContent).not.toContain('Review before signing');
  });

  it('quotes a selected plan before preparing a direct payment without a request or browser destination', async () => {
    const directQuote = {
      ...quotedQuote, quoteId: 'quote-direct', requestId: undefined, paymentType: 'direct' as const,
      planId: 'plan-1', planName: 'Confirmed test plan',
    };
    const directPrepared = {
      ...quotedPrepared, quoteId: directQuote.quoteId, quote: directQuote,
      payment: {
        ...quotedPrepared.payment, requestId: undefined, planId: 'plan-1', planName: 'Confirmed test plan',
        paymentType: 'direct' as const, amountNGN: 1000, providerName: directProvider.name,
        stellarQuoteId: directQuote.quoteId,
      },
    };
    mocks.api.mockImplementation(async (path: string) => {
      if (path === '/payments/stellar/quote') return { ...directQuote, quote: directQuote };
      if (path === '/payments/stellar/prepare') return directPrepared;
      throw new Error(`Unexpected API path: ${path}`);
    });
    await render(<VarialWalletProvider><PaymentPanel provider={directProvider} onRefresh={vi.fn()} /></VarialWalletProvider>);
    await click(button('Connect Wallet'));
    await click(button('Get NGN quote & prepare Testnet payment'));

    const quoteCall = mocks.api.mock.calls.find(([path]) => path === '/payments/stellar/quote');
    const prepareCall = mocks.api.mock.calls.find(([path]) => path === '/payments/stellar/prepare');
    expect(JSON.parse(quoteCall?.[1].body as string)).toEqual({ providerId: directProvider.id, planId: 'plan-1', source: ADDRESS });
    expect(JSON.parse(prepareCall?.[1].body as string)).toEqual({ providerId: directProvider.id, planId: 'plan-1', quoteId: 'quote-direct', source: ADDRESS });
    expect(container.textContent).toContain('Direct Testnet payment');
    expect(container.textContent).toContain('Solar');
    expect(container.textContent).toContain('Verified (platform)');
    expect(container.textContent).toContain('Enugu: Enugu');
    expect(container.textContent).toContain(SHARED_RECEIVER);
  });

  it('allows an unverified available listing through the clearly labeled shared Testnet demo flow', async () => {
    const directQuote = {
      ...quotedQuote, quoteId: 'quote-unverified', requestId: undefined, paymentType: 'direct' as const,
      planId: 'plan-1', planName: 'Confirmed test plan',
    };
    const directPrepared = {
      ...quotedPrepared, quoteId: directQuote.quoteId, quote: directQuote,
      payment: { ...quotedPrepared.payment, requestId: undefined, planId: 'plan-1', planName: 'Confirmed test plan', paymentType: 'direct' as const, amountNGN: 1000 },
    };
    mocks.api.mockImplementation(async (path: string) => {
      if (path === '/payments/stellar/quote') return { ...directQuote, quote: directQuote };
      if (path === '/payments/stellar/prepare') return directPrepared;
      throw new Error(`Unexpected API path: ${path}`);
    });
    await render(<VarialWalletProvider><PaymentPanel provider={{
      ...directProvider, verification: 'Pending verification', stellarPublicKey: undefined,
      stellarWalletVerified: false, paymentEligible: true,
      paymentEligibilityReason: 'Testnet demonstration only: provider verification and wallet are not required.',
    }} onRefresh={vi.fn()} /></VarialWalletProvider>);
    await click(button('Connect Wallet'));
    await click(button('Get NGN quote & prepare Testnet payment'));
    expect(container.textContent).toContain('Unverified listing — Testnet demo only');
    expect(container.textContent).toContain('A payment does not verify this provider.');
    expect(container.textContent).toContain(SHARED_RECEIVER);
    expect(mocks.api).toHaveBeenCalledWith('/payments/stellar/quote', expect.anything());
    expect(mocks.api).toHaveBeenCalledWith('/payments/stellar/prepare', expect.anything());
  });

  it('shows review details before signing and renders verified hash and Explorer link', async () => {
    mocks.api.mockImplementation(async (path: string) => {
      if (path === '/payments/stellar/prepare') return prepared;
      if (path === '/payments/payment-1/stellar/submit') return {
        payment: payment('Verified'), txHash: HASH, explorerUrl: EXPLORER_URL,
      };
      throw new Error(`Unexpected API path: ${path}`);
    });
    const onRefresh = vi.fn();
    await renderPanel(onRefresh);
    await click(button('Connect Wallet'));
    await click(button('Prepare Testnet payment'));

    expect(container.textContent).toContain('nothing has been signed or submitted yet');
    expect(button('Sign with VARIAL').disabled).toBe(true);
    expect(mocks.signVarialTransaction).not.toHaveBeenCalled();

    await reviewAndSign();
    expect(mocks.signVarialTransaction).toHaveBeenCalledWith('unsigned-envelope', {
      networkPassphrase: PASSPHRASE, address: ADDRESS,
    });
    expect(mocks.api).toHaveBeenCalledWith('/payments/payment-1/stellar/submit', expect.objectContaining({ method: 'POST' }));
    const submission = mocks.api.mock.calls.find(([path]) => path === '/payments/payment-1/stellar/submit');
    expect(JSON.parse(submission?.[1].body as string)).toEqual({ signedXdr: 'signed-envelope' });
    expect(container.textContent).toContain('Verified');
    expect(container.textContent).toContain(HASH);
    expect(container.querySelector(`a[href="${EXPLORER_URL}"]`)).not.toBeNull();
    expect(onRefresh).toHaveBeenCalled();
  });

  it.each([
    { status: 'Verification pending' as PaymentStatus, label: 'Verification pending' },
    { status: 'Failed' as PaymentStatus, label: 'Failed' },
  ])('keeps the hash and Testnet Explorer link visible for $label outcomes', async ({ status, label }) => {
    let reconciliationCalls = 0;
    mocks.api.mockImplementation(async (path: string) => {
      if (path === '/payments/stellar/prepare') return prepared;
      if (path === '/payments/payment-1/stellar/submit') return { payment: payment(status), txHash: HASH };
      if (path === '/payments/payment-1/stellar/reconcile') {
        reconciliationCalls += 1;
        if (status === 'Verification pending' && reconciliationCalls === 1) throw new Error('Horizon is still indexing this transaction.');
        return { payment: payment('Verified'), txHash: HASH, message: 'Horizon confirmed this Testnet payment.' };
      }
      throw new Error(`Unexpected API path: ${path}`);
    });
    await connectAndPrepare();
    await reviewAndSign();
    if (status === 'Verification pending') await act(async () => { await new Promise((resolve) => setTimeout(resolve, 1100)); });

    expect(container.textContent).toContain(label);
    expect(container.textContent).toContain(HASH);
    expect(container.querySelector(`a[href="${EXPLORER_URL}"]`)).not.toBeNull();
    if (status === 'Failed') expect(container.textContent).toContain('No verified payment was recorded');
    else {
      expect(container.textContent).toContain('outcome is not yet known');
      await click(button('Check Horizon status'));
      expect(container.textContent).toContain('Stellar Testnet transaction independently verified');
      expect(mocks.api.mock.calls.filter(([path]) => path === '/payments/payment-1/stellar/submit')).toHaveLength(1);
    }
  });

  it('shows the NGN quotation and binds the quote ID to submission', async () => {
    mocks.api.mockImplementation(async (path: string) => {
      if (path === '/payments/stellar/prepare') return quotedPrepared;
      if (path === '/payments/payment-1/stellar/submit') return { payment: payment('Verified'), txHash: HASH };
      throw new Error(`Unexpected API path: ${path}`);
    });
    await renderPanel();
    await click(button('Connect Wallet'));
    await click(button('Prepare Testnet payment'));

    expect(container.textContent).toContain('NGN plan quotation');
    expect(container.textContent).toContain('NGN plan price');
    expect(container.textContent).toContain('₦1,000');
    expect(container.textContent).toContain('0.6666667 XLM');
    expect(container.textContent).toContain('₦1500.00 NGN per XLM');
    expect(container.textContent).toContain('Estimated Stellar network fee');
    expect(container.textContent).toContain('0.0000100 XLM');
    expect(container.textContent).toContain('demonstration-only');
    expect(container.textContent).toContain('quote-1');

    await reviewAndSign();
    const submission = mocks.api.mock.calls.find(([path]) => path === '/payments/payment-1/stellar/submit');
    expect(JSON.parse(submission?.[1].body as string)).toEqual({ signedXdr: 'signed-envelope', quoteId: 'quote-1' });
  });

  it('does not request a new signature after the quotation expires', async () => {
    mocks.api.mockImplementation(async (path: string) => {
      if (path === '/payments/stellar/prepare') return quotedPrepared;
      throw new Error(`Unexpected API path: ${path}`);
    });
    await renderPanel();
    await click(button('Connect Wallet'));
    await click(button('Prepare Testnet payment'));
    const dateNow = vi.spyOn(Date, 'now').mockReturnValue(Date.parse(quotedQuote.expiresAt) + 1);
    try {
      await reviewAndSign();
      expect(mocks.signVarialTransaction).not.toHaveBeenCalled();
      expect(mocks.api.mock.calls.some(([path]) => path === '/payments/payment-1/stellar/submit')).toBe(false);
      expect(container.textContent).toContain('quotation has expired');
    } finally { dateNow.mockRestore(); }
  });

  it('does not submit when VARIAL signing is rejected', async () => {
    mocks.api.mockResolvedValue(prepared);
    mocks.signVarialTransaction.mockRejectedValue(new Error('User rejected this request.'));
    await connectAndPrepare();
    await reviewAndSign();

    expect(container.textContent).toContain('No transaction was submitted');
    expect(container.textContent).toContain('User rejected this request.');
    expect(mocks.api.mock.calls.some(([path]) => path === '/payments/payment-1/stellar/submit')).toBe(false);
  });

  it('blocks direct payment initiation when no confirmed plan price exists', async () => {
    await render(<VarialWalletProvider><PaymentPanel provider={{ ...directProvider, plans: [] }} onRefresh={vi.fn()} /></VarialWalletProvider>);
    expect(container.textContent).toContain('Contact provider for pricing');
    expect(container.textContent).toContain('confirmed positive plan price');
    expect(container.querySelector('button')).toBeNull();
    expect(mocks.api).not.toHaveBeenCalled();
  });

  it('explains why a real provider cannot receive a payment', async () => {
    await render(<VarialWalletProvider><PaymentPanel provider={{
      ...directProvider, demo: false, paymentEligible: false,
      paymentEligibilityReason: 'Real providers require actual onboarding and a valid provider-controlled destination.',
    }} onRefresh={vi.fn()} /></VarialWalletProvider>);
    expect(container.textContent).toContain('Testnet payment demonstration unavailable');
    expect(container.textContent).toContain('actual onboarding');
    expect(mocks.api).not.toHaveBeenCalled();
  });

  it('labels the Testnet demo request and does not offer a fake NGN demo record', async () => {
    await render(<VarialWalletProvider><PaymentPanel request={{ ...request, testnetDemo: true }} onRefresh={vi.fn()} /></VarialWalletProvider>);
    expect(container.textContent).toContain('PowerCircle Testnet Demo Provider');
    expect(container.textContent).toContain('no real company partnership');
    expect(container.textContent).not.toContain('Record demo payment');
  });

  it('blocks a request-linked panel when current provider prerequisites are missing', async () => {
    await render(<VarialWalletProvider><PaymentPanel request={{
      ...request, providerAvailable: false, providerVerification: 'Pending verification',
      providerHasConfirmedPrice: false, providerStellarConfigured: false,
    }} onRefresh={vi.fn()} /></VarialWalletProvider>);
    expect(container.textContent).toContain('Payment unavailable');
    expect(container.textContent).toContain('Contact the provider for pricing');
    expect(container.querySelector('button')).toBeNull();
    expect(mocks.api).not.toHaveBeenCalled();
  });
});
