// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import SignInPage from './SignInPage';

const mocks = vi.hoisted(() => ({ api: vi.fn(), login: vi.fn(), logout: vi.fn(), demoLogin: vi.fn() }));
vi.mock('../lib/api', async (importOriginal) => ({ ...(await importOriginal<typeof import('../lib/api')>()), api: mocks.api }));
vi.mock('../lib/auth', () => ({ useAuth: () => ({ login: mocks.login, logout: mocks.logout, demoLogin: mocks.demoLogin, user: null, loading: false }) }));
vi.mock('../components/Layout', () => ({ Layout: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  mocks.api.mockReset().mockResolvedValue({ mode: 'postgres' });
  mocks.login.mockReset();
  mocks.logout.mockReset();
  mocks.demoLogin.mockReset();
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

async function renderAt(path: string) {
  await act(async () => root.render(<MemoryRouter initialEntries={[path]}><Routes><Route path="/internal/review" element={<p>Internal review queue</p>} /><Route path="*" element={<SignInPage />} /></Routes></MemoryRouter>));
}

async function fillAndSubmit() {
  await act(async () => {
    const email = container.querySelector('#email') as HTMLInputElement;
    const password = container.querySelector('#password') as HTMLInputElement;
    const emailSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    const passwordSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    emailSetter?.call(email, 'reviewer@example.test');
    passwordSetter?.call(password, 'reviewer password');
    email.dispatchEvent(new Event('input', { bubbles: true }));
    email.dispatchEvent(new Event('change', { bubbles: true }));
    password.dispatchEvent(new Event('input', { bubbles: true }));
    password.dispatchEvent(new Event('change', { bubbles: true }));
    container.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

describe('restricted reviewer sign-in', () => {
  it('lets an authorized admin account reach the internal queue from the internal sign-in route', async () => {
    mocks.login.mockResolvedValue({ id: 'admin-1', email: 'reviewer@example.test', role: 'admin' });
    await renderAt('/internal/signin');
    expect(container.textContent).toContain('Authorized PowerCircle reviewers only');
    await fillAndSubmit();
    expect(container.textContent).toContain('Internal review queue');
  });

  it('does not expose internal signup and rejects admin accounts from public sign-in', async () => {
    mocks.login.mockResolvedValue({ id: 'admin-1', email: 'reviewer@example.test', role: 'admin' });
    await renderAt('/signin');
    expect(container.textContent).toContain('Create an account');
    await fillAndSubmit();
    expect(mocks.logout).toHaveBeenCalledOnce();
    expect(container.textContent).toContain('Authorized reviewers must use the internal review sign-in.');
    expect(container.textContent).not.toContain('Internal review queue');
  });
});
