// @vitest-environment jsdom
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Provider } from '../lib/types';

const mocks = vi.hoisted(() => ({ api: vi.fn() }));

vi.mock('../lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/api')>();
  return { ...actual, api: mocks.api };
});
vi.mock('../lib/auth', () => ({ useAuth: () => ({ user: null }) }));
vi.mock('../components/Layout', () => ({ Layout: ({ children }: { children: ReactNode }) => <div>{children}</div> }));
vi.mock('../components/LocationPicker', () => ({
  LocationPicker: ({ state, onChange }: { state: string; onChange: (state: string, city: string) => void }) => <div>
    <label htmlFor="location-state">Search location · State</label>
    <select id="location-state" value={state} onChange={(event) => onChange(event.target.value, '')}>
      <option value="">Select a state</option><option value="Lagos">Lagos</option><option value="Enugu">Enugu</option>
    </select>
  </div>,
}));

import MarketplacePage from './MarketplacePage';

const demoProvider: Provider = {
  id: 'demo-provider-greengrid', userId: 'demo-user-greengrid', name: 'GreenGrid Demo',
  description: 'Fictional demonstration provider.', category: 'Solar', verification: 'Verified (platform)',
  regulatoryNote: 'Demo verification only.', serviceAreas: [{ state: 'Lagos', cities: ['Ikeja'] }],
  services: [], plans: [], requirements: [], residential: true, commercial: true, available: true,
  rating: 0, reviewCount: 0, demo: true,
};

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  mocks.api.mockReset();
  mocks.api.mockResolvedValue({ providers: [demoProvider], demo: true });
});

afterEach(async () => {
  await act(async () => { root.unmount(); });
  container.remove();
});

async function renderMarketplace() {
  await act(async () => { root.render(<MemoryRouter><MarketplacePage /></MemoryRouter>); });
}
async function chooseStateAndSearch(state = 'Lagos', subscriptionType = '') {
  const stateSelect = container.querySelector<HTMLSelectElement>('#location-state')!;
  await act(async () => {
    stateSelect.value = state;
    stateSelect.dispatchEvent(new Event('change', { bubbles: true }));
  });
  if (subscriptionType) {
    const subscription = container.querySelector<HTMLSelectElement>('#billing')!;
    await act(async () => {
      subscription.value = subscriptionType;
      subscription.dispatchEvent(new Event('change', { bubbles: true }));
    });
  }
  const button = Array.from(container.querySelectorAll('button')).find((item) => item.textContent === 'Search');
  await act(async () => { button!.click(); await Promise.resolve(); });
}

describe('MarketplacePage state search', () => {
  it('waits for Search, queries provider coverage in the selected state, and labels demo results', async () => {
    await renderMarketplace();
    expect(mocks.api).not.toHaveBeenCalledWith(expect.stringContaining('/providers?'));
    await chooseStateAndSearch();
    expect(mocks.api).toHaveBeenCalledWith('/providers?state=Lagos');
    expect(container.textContent).toContain('Demo Provider');
    expect(container.textContent).toContain('Fictional demo listing');
    expect(container.textContent).toContain('not regulatory licensing or independent verification');
  });

  it('offers only state and subscription-type filters, and submits both in the actual search', async () => {
    await renderMarketplace();
    expect(container.querySelector('#location-state')).not.toBeNull();
    expect(container.querySelector('#location-city')).toBeNull();
    expect(container.querySelector('#billing')).not.toBeNull();
    expect(container.querySelector('#evidence-state')).toBeNull();
    expect(container.querySelector('#evidence-lga')).toBeNull();
    expect(container.querySelector('#evidence-community')).toBeNull();
    expect(container.querySelector('#project-status')).toBeNull();
    await chooseStateAndSearch('Enugu', 'Prepaid');
    expect(mocks.api).toHaveBeenCalledWith('/providers?state=Enugu&billing=Prepaid');
  });

  it('carries the Demo Provider label into the comparison table', async () => {
    await renderMarketplace();
    await chooseStateAndSearch();
    const checkbox = container.querySelector<HTMLInputElement>('input[type="checkbox"]');
    expect(checkbox).not.toBeNull();
    await act(async () => { checkbox!.click(); });
    const compareButton = Array.from(container.querySelectorAll('button')).find((button) => button.textContent === 'Compare 1 provider');
    expect(compareButton).toBeDefined();
    await act(async () => { compareButton!.click(); });
    expect(container.querySelector('[role="dialog"]')?.textContent).toContain('Demo Provider');
  });
});
