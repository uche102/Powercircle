// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../lib/api';
import type { Provider } from '../lib/types';
import { ProviderWalletForm } from './ProviderWalletForm';

const mocks = vi.hoisted(() => ({ api: vi.fn() }));
vi.mock('../lib/api', async (importOriginal) => ({ ...(await importOriginal<typeof import('../lib/api')>()), api: mocks.api }));

const provider: Provider = {
  id: 'provider-1', userId: 'provider-user', name: 'Provider One', description: 'Provider listing.', category: 'Solar',
  verification: 'Pending verification', regulatoryNote: 'Pending platform review.', serviceAreas: [], services: [], plans: [], requirements: [],
  residential: true, commercial: false, available: true, stellarWalletVerified: false, demo: false, rating: 0, reviewCount: 0,
};
const savedAddress = 'GCTESTNETPUBLICADDRESS';
let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container);
  mocks.api.mockReset();
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); });

async function setAddress(value: string) {
  const input = container.querySelector('input') as HTMLInputElement;
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    setter?.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
}

async function submit() {
  await act(async () => {
    container.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

async function render(onUpdated = vi.fn()) {
  await act(async () => root.render(<ProviderWalletForm provider={provider} onUpdated={onUpdated} />));
  return onUpdated;
}

describe('provider wallet save status', () => {
  it('confirms an address as saved when PATCH errors after persistence', async () => {
    const updated = vi.fn();
    const savedProvider = { ...provider, stellarPublicKey: savedAddress, stellarNetwork: 'testnet', stellarWalletVerified: true };
    mocks.api.mockImplementation(async (path: string) => {
      if (path === '/provider/me/wallet') throw new ApiError('Unexpected server error.', 500, 'ref-wallet-write');
      if (path === '/provider/me') return { provider: savedProvider };
      throw new Error(`Unexpected route ${path}`);
    });
    await render(updated);
    await setAddress(savedAddress);
    await submit();

    expect(container.textContent).toContain('Wallet address is saved.');
    expect(container.textContent).toContain('saved address was confirmed');
    expect(container.querySelector('[role="alert"]')).toBeNull();
    expect(updated).toHaveBeenCalledWith(expect.objectContaining({ stellarPublicKey: savedAddress, stellarWalletVerified: true }));
  });

  it('says the address was not saved and explains the validation error when reload confirms no change', async () => {
    mocks.api.mockImplementation(async (path: string) => {
      if (path === '/provider/me/wallet') throw new ApiError('Enter a valid Stellar public address.', 400);
      if (path === '/provider/me') return { provider };
      throw new Error(`Unexpected route ${path}`);
    });
    await render();
    await setAddress('not-a-stellar-address');
    await submit();

    expect(container.querySelector('[role="alert"]')?.textContent).toContain('Wallet address was not saved');
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('Enter a valid Stellar public address.');
    expect(container.textContent).toContain('No provider receiving wallet is registered.');
  });
});
