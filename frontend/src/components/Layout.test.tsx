// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Layout } from './Layout';

vi.mock('../lib/auth', () => ({ useAuth: () => ({ user: null, logout: vi.fn() }) }));
vi.mock('./WalletConnectButton', () => ({ WalletConnectButton: () => null }));

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  localStorage.clear();
  document.documentElement.classList.remove('dark');
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  document.documentElement.classList.remove('dark');
  container.remove();
});

describe('PowerCircle theme preference', () => {
  it('toggles dark mode and persists the choice', async () => {
    await act(async () => root.render(<MemoryRouter><Layout><p>Page content</p></Layout></MemoryRouter>));
    const darkButton = container.querySelector('button[aria-label="Switch to dark mode"]') as HTMLButtonElement;
    expect(darkButton).toBeTruthy();

    await act(async () => darkButton.click());
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(localStorage.getItem('powercircle-theme')).toBe('dark');

    const lightButton = container.querySelector('button[aria-label="Switch to light mode"]') as HTMLButtonElement;
    await act(async () => lightButton.click());
    expect(document.documentElement.classList.contains('dark')).toBe(false);
    expect(localStorage.getItem('powercircle-theme')).toBe('light');
  });

  it('shows decorative blue electricity sparks on every layout page, without adding videos', async () => {
    await act(async () => root.render(<MemoryRouter><Layout><p>Page content</p></Layout></MemoryRouter>));
    expect(container.querySelectorAll('.energy-spark')).toHaveLength(8);
    expect(container.querySelector('iframe')).toBeNull();
    expect(container.textContent).not.toContain('Play short video');
  });

  it('keeps the public site login-free while linking directly to the planner', async () => {
    await act(async () => root.render(<MemoryRouter><Layout><p>Page content</p></Layout></MemoryRouter>));
    expect([...container.querySelectorAll('a')].some((link) => link.textContent?.includes('Energy planner'))).toBe(true);
    expect(container.textContent).not.toContain('Sign in');
    expect(container.textContent).not.toContain('Get started');
    expect(container.textContent).not.toContain('Join the marketplace');
    expect(container.textContent).not.toContain('Marketplace');
    expect(container.textContent).not.toContain('Stellar Testnet');
    expect(container.textContent).toContain('No payment processing');
  });
});
