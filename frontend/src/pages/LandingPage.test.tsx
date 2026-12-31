// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import LandingPage from './LandingPage';

vi.mock('../lib/auth', () => ({ useAuth: () => ({ user: null, logout: vi.fn() }) }));
vi.mock('../components/InteractiveEnergyOrb', () => ({ InteractiveEnergyOrb: () => <div aria-hidden="true" /> }));

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  localStorage.clear();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

describe('planner-first homepage', () => {
  it('promotes household planning without fabricated plan prices or payment claims', async () => {
    await act(async () => root.render(<MemoryRouter><LandingPage /></MemoryRouter>));
    expect(container.textContent).toContain('Make sense of home power.');
    expect(container.textContent).toContain('The PowerCircle loop');
    expect(container.textContent).toContain('Improve');
    expect(container.textContent).toContain('Open the energy planner');
    expect(container.textContent).toContain('No login needed for planning');
    expect(container.textContent).toContain('Optional Testnet proof');
    expect(container.textContent).toContain('No payment');
    expect(container.textContent).not.toContain('Marketplace');
    expect(container.textContent).not.toContain('Stellar');
    expect(container.textContent).not.toContain('₦');
    expect(container.textContent).not.toContain('Live workflow');
  });
});
