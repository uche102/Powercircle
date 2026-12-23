// @vitest-environment jsdom
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ api: vi.fn() }));
vi.mock('../lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/api')>();
  return { ...actual, api: mocks.api };
});
vi.mock('../lib/auth', () => ({ useAuth: () => ({ user: { id: 'consumer-1', name: 'Consumer', email: 'consumer@example.test', role: 'consumer', createdAt: '2026-01-01T00:00:00.000Z' } }) }));
vi.mock('../components/DashboardShell', () => ({ DashboardShell: ({ children }: { children: ReactNode }) => <main>{children}</main> }));

import RequestDetailsPage from './RequestDetailsPage';

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container);
  mocks.api.mockReset();
  mocks.api.mockImplementation(async (path: string) => {
    if (path === '/requests') return { requests: [{
      id: 'request-1', consumerId: 'consumer-1', consumerName: 'Consumer', providerId: 'provider-1', providerName: 'Provider',
      planId: 'plan-1', planName: 'Monthly plan', state: 'Lagos', city: 'Ikeja', address: 'Test address',
      status: 'Pending', createdAt: '2026-12-20T10:00:00.000Z', updatedAt: '2026-12-20T10:00:00.000Z',
    }] };
    if (path === '/requests/request-1/messages') return { messages: [] };
    if (path === '/providers/provider-1/contact') return { phoneNumber: '+234 801 234 5678' };
    throw new Error(`Unexpected request: ${path}`);
  });
});

afterEach(async () => {
  await act(async () => { root.unmount(); }); container.remove();
});

describe('request chat contact details', () => {
  it('shows a provider-entered phone link to the consumer inside the in-app chat', async () => {
    await act(async () => {
      root.render(<MemoryRouter initialEntries={['/requests/request-1']}><Routes><Route path="/requests/:id" element={<RequestDetailsPage />} /></Routes></MemoryRouter>);
      await Promise.resolve(); await Promise.resolve();
    });
    expect(mocks.api).toHaveBeenCalledWith('/providers/provider-1/contact');
    const phoneLink = container.querySelector<HTMLAnchorElement>('a[href="tel:+2348012345678"]');
    expect(phoneLink?.textContent).toBe('+234 801 234 5678');
    expect(container.textContent).toContain('In-app chat');
  });
});
