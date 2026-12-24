// @vitest-environment jsdom
import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { VarialWalletProvider } from '../lib/varialWalletContext';
import type { Payment, Provider } from '../lib/types';
import { ProviderWalletTransferPanel } from './ProviderWalletTransferPanel';

const mocks = vi.hoisted(() => ({ api: vi.fn(), connectVarialWallet: vi.fn(), signVarialTransaction: vi.fn() }));
vi.mock('../lib/api', async (importOriginal) => ({ ...(await importOriginal<typeof import('../lib/api')>()), api: mocks.api }));
vi.mock('../lib/varialWallet', () => ({
  TESTNET_PASSPHRASE: 'Test SDF Network ; September 2015',
  connectVarialWallet: mocks.connectVarialWallet,
  signVarialTransaction: mocks.signVarialTransaction,
}));

const source = 'GCTESTNETPUBLICKEY';
const recipient = 'GD2TT34PIOZN25CHPVA2JNU5UKHDTS2SA6T4K6KXJTLPCGBRX347JZB2';
const provider: Provider = {
  id: 'pending-provider', userId: 'provider-user', name: 'Pending Provider', description: 'Pending listing with no priced plans.',
  category: 'Solar', verification: 'Pending verification', regulatoryNote: 'Pending review.',
  serviceAreas: [{ state: 'Lagos', cities: ['Ikeja'] }], services: [], plans: [], requirements: [],
  residential: true, commercial: true, available: false, paymentEligible: false,
  paymentEligibilityReason: 'A plan price is not present.', rating: 0, reviewCount: 0, demo: false,
};
const payment: Payment = {
  id: 'payment-wallet-transfer', paymentType: 'direct', consumerId: 'consumer', providerId: provider.id,
  amountNGN: null, asset: 'XLM', amountAsset: '0.7500000', status: 'Pending', network: 'testnet', demo: false,
  stellarSource: source, stellarDestination: recipient, stellarMemo: 'PC-payment-wallet-transfer',
  createdAt: '2026-12-21T00:00:00.000Z',
};
const prepared = {
  paymentId: payment.id, unsignedXdr: 'unsigned-envelope', txHash: 'a'.repeat(64),
  network: 'testnet' as const, networkPassphrase: 'Test SDF Network ; September 2015',
  payment, source, destination: recipient, asset: 'XLM' as const, amount: '0.7500000',
  memo: 'PC-payment-wallet-transfer', networkFee: '0.0000100',
};

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container);
  mocks.api.mockReset(); mocks.connectVarialWallet.mockReset(); mocks.signVarialTransaction.mockReset();
  mocks.connectVarialWallet.mockResolvedValue({ address: source, network: 'TESTNET', networkPassphrase: 'Test SDF Network ; September 2015' });
  mocks.signVarialTransaction.mockResolvedValue({ signedXdr: 'signed-envelope' });
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); });

async function click(element: Element) {
  await act(async () => { (element as HTMLElement).click(); await new Promise((resolve) => setTimeout(resolve, 0)); });
}
function button(label: string) {
  const found = [...container.querySelectorAll('button')].find((item) => item.textContent?.includes(label));
  if (!found) throw new Error(`Button not found: ${label}`);
  return found as HTMLButtonElement;
}
async function render(element: ReactElement) { await act(async () => root.render(element)); }

describe('configured provider-recipient Testnet transfers', () => {
  it('prepares an unpriced, unavailable listing transfer and requires recipient review before VARIAL signing', async () => {
    const onRefresh = vi.fn();
    mocks.api.mockImplementation((path) => path === '/payments/stellar/estimate'
      ? Promise.resolve({ amountXlm: '0.75', amountNgnEstimate: '1125.00', ngnPerXlm: '1500.00', demonstrationOnly: true })
      : Promise.resolve(prepared));
    await render(<VarialWalletProvider><ProviderWalletTransferPanel provider={provider} onRefresh={onRefresh} /></VarialWalletProvider>);
    expect(container.textContent).toContain('Pending verification');
    expect(container.textContent).toContain('demo rate');
    expect(button('Prepare Testnet transfer').disabled).toBe(true);

    await click(button('Connect Wallet'));
    const amount = container.querySelector('input[type="number"]') as HTMLInputElement;
    await act(async () => { const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set; setter?.call(amount, '0.75'); amount.dispatchEvent(new Event('input', { bubbles: true })); amount.dispatchEvent(new Event('change', { bubbles: true })); });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 300)); });
    expect(mocks.api).toHaveBeenCalledWith('/payments/stellar/estimate', expect.objectContaining({ method: 'POST' }));
    expect(container.textContent).toContain('Indicative value: ₦1,125.00 at ₦1500.00 per XLM (demo rate).');
    await click(button('Prepare Testnet transfer'));
    expect(mocks.api).toHaveBeenCalledWith('/payments/stellar/prepare', expect.objectContaining({ method: 'POST' }));
    const prepareCall = mocks.api.mock.calls.find(([path]) => path === '/payments/stellar/prepare');
    const body = JSON.parse(prepareCall?.[1].body as string);
    expect(body).toEqual({ providerId: provider.id, source, amountAsset: '0.75' });
    expect(body).not.toHaveProperty('destination');
    expect(container.textContent).toContain(recipient);
    expect(mocks.signVarialTransaction).not.toHaveBeenCalled();

    const review = container.querySelector('input[type="checkbox"]')!;
    await click(review);
    await click(button('Sign with VARIAL'));
    expect(mocks.signVarialTransaction).toHaveBeenCalledWith('unsigned-envelope', {
      address: source, networkPassphrase: 'Test SDF Network ; September 2015',
    });
    expect(mocks.api).toHaveBeenCalledWith(`/payments/${payment.id}/stellar/submit`, expect.objectContaining({ method: 'POST' }));
    expect(button('Check Horizon status')).toBeDefined();
    expect(container.textContent).toContain('Do not send another transfer while it is pending.');
    await click(button('Check Horizon status'));
    expect(mocks.api).toHaveBeenCalledWith(`/payments/${payment.id}/stellar/reconcile`, { method: 'POST' });
    expect(mocks.api.mock.calls.filter(([path]) => path === `/payments/${payment.id}/stellar/submit`)).toHaveLength(1);
    expect(onRefresh).toHaveBeenCalled();
  });
});
