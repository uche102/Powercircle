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
vi.mock('../components/LocationPicker', () => ({ LocationPicker: () => null }));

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

describe('MarketplacePage demo propagation', () => {
  it('renders the Demo Provider label from the API response', async () => {
    await act(async () => {
      root.render(<MemoryRouter><MarketplacePage /></MemoryRouter>);
    });
    expect(mocks.api).toHaveBeenCalledWith(expect.stringContaining('/providers?'));
    expect(container.textContent).toContain('Demo Provider');
    expect(container.textContent).toContain('Fictional demo listing');
    expect(container.textContent).toContain('not regulatory licensing or independent verification');
  });

  it('provides state, LGA, community, and project-status discovery controls', async () => {
    await act(async () => { root.render(<MemoryRouter><MarketplacePage /></MemoryRouter>); });
    expect(container.querySelector('#evidence-state')).not.toBeNull();
    expect(container.querySelector('#evidence-lga')).not.toBeNull();
    expect(container.querySelector('#evidence-community')).not.toBeNull();
    expect(container.querySelector('#project-status')).not.toBeNull();
    expect(container.textContent).toContain('Evidence ≠ availability ≠ verification ≠ payment eligibility');
  });

  it('carries the Demo Provider label into the comparison table', async () => {
    await act(async () => {
      root.render(<MemoryRouter><MarketplacePage /></MemoryRouter>);
    });
    const checkbox = container.querySelector<HTMLInputElement>('input[type="checkbox"]');
    expect(checkbox).not.toBeNull();
    await act(async () => { checkbox!.click(); });
    const compareButton = Array.from(container.querySelectorAll('button')).find((button) => button.textContent === 'Compare 1 provider');
    expect(compareButton).toBeDefined();
    await act(async () => { compareButton!.click(); });
    expect(container.querySelector('[role="dialog"]')?.textContent).toContain('Demo Provider');
  });
});
