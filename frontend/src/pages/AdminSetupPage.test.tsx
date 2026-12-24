import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import AdminSetupPage from './AdminSetupPage';

vi.mock('../components/Layout', () => ({
  Layout: ({ children }: { children: ReactNode }) => <main>{children}</main>,
}));
vi.mock('react-router-dom', () => ({
  Link: ({ to, children }: { to: string; children: ReactNode }) => <a href={to}>{children}</a>,
}));

describe('public initial admin setup page', () => {
  it('offers an unauthenticated first-admin form and explains the separate token', () => {
    const markup = renderToStaticMarkup(<AdminSetupPage />);
    expect(markup).toContain('Create the first admin login');
    expect(markup).toContain('ADMIN_SETUP_TOKEN');
    expect(markup).toContain('Account name');
    expect(markup).toContain('One-time admin setup token');
    expect(markup).toContain('Back to sign in');
  });
});
