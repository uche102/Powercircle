// @vitest-environment jsdom
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Payment } from '../lib/types';

const mocks = vi.hoisted(() => ({ api: vi.fn(), user: { id: 'consumer-1', name: 'Test Consumer', role: 'consumer' as const } }));
vi.mock('../lib/api', async (importOriginal) => ({ ...(await importOriginal<typeof import('../lib/api')>()), api: mocks.api }));
vi.mock('../lib/auth', () => ({ useAuth: () => ({ user: mocks.user }) }));
vi.mock('../components/DashboardShell', () => ({ DashboardShell: ({ children }: { children: ReactNode }) => <main>{children}</main> }));
vi.mock('../components/PaymentPanel', () => ({ PaymentPanel: () => null }));
vi.mock('../components/ProviderWalletTransferPanel', () => ({ ProviderWalletTransferPanel: () => null }));

import PaymentsPage from './PaymentsPage';

const payment: Payment = {
  id: 'pay-direct-manual', paymentType: 'direct', providerName: 'Example Provider',
  consumerId: 'consumer-1', providerId: 'provider-1', amountNGN: null, asset: 'XLM', amountAsset: '0.75',
  status: 'Verified', network: 'testnet', demo: false, createdAt: '2026-12-21T00:00:00.000Z',
  stellarNgnEstimate: '1125.00', stellarNgnEstimateRate: '1500.00', stellarNgnEstimateRateBasis: 'current demo rate',
};

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container);
  mocks.api.mockReset();
  mocks.api.mockImplementation((path: string) => {
    if (path === '/payments') return Promise.resolve({ payments: [payment] });
    if (path === '/providers') return Promise.resolve({ providers: [] });
    if (path === '/health') return Promise.resolve({ soroban: { configured: false, writeConfigured: false } });
    return Promise.resolve({});
  });
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); });

describe('payment history NGN estimate display', () => {
  it('shows a manually entered XLM transfer estimate with its demo-rate caveat', async () => {
    await act(async () => {
      root.render(<MemoryRouter><PaymentsPage role="consumer" /></MemoryRouter>);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(container.textContent).toContain('0.75 XLM');
    expect(container.textContent).toContain('Indicative NGN estimate: ₦1,125.00');
    expect(container.textContent).toContain('₦1500.00 per XLM (current demo rate)');
    expect(container.textContent).toContain('not live FX or naira settlement');
    expect(container.textContent).toContain('Payment reference ID');
    expect(container.textContent).toContain(payment.id);
    expect(container.textContent).toContain('No Soroban reference for direct payments');
    expect(container.querySelector('[aria-label="Payment records"] article')?.textContent).toContain('Example Provider');
    expect(container.querySelector('[aria-label="Payment records"]')?.className).toContain('xl:hidden');
  });
});
