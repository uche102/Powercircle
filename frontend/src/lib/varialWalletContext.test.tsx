// @vitest-environment jsdom
import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WalletConnectButton } from '../components/WalletConnectButton';
import { TESTNET_PASSPHRASE, type VarialWalletLifecycleSdk } from './varialWallet';
import { VarialWalletProvider, type ConsumerWalletAdapter } from './varialWalletContext';
import { TOKEN_KEY, USER_KEY } from './api';

const ADDRESS_A = 'GCTESTNETPUBLICKEY';
const ADDRESS_B = 'GDSECONDTESTNETPUBLICKEY';
const ADDRESS_C = 'GTHIRD...';
const PUBLIC_PASSPHRASE = 'Public Global Stellar Network ; September 2015';

type WatchCallback = (params: { address: string; network: string; networkPassphrase: string; error?: { message: string } }) => void;

class FakeWatcher {
  static instances: FakeWatcher[] = [];
  callback?: WatchCallback;
  stopped = false;
  constructor(public timeout: number) { FakeWatcher.instances.push(this); }
  watch(callback: WatchCallback) { this.callback = callback; return {}; }
  stop() { this.stopped = true; }
  emit(params: { address: string; network: string; networkPassphrase: string; error?: { message: string } }) {
    this.callback?.(params);
  }
}

function fakeSdk() {
  let address = ADDRESS_A;
  let connected = true;
  const sdk = {
    isConnected: vi.fn(async () => ({ isConnected: connected })),
    getAddress: vi.fn(async () => ({ address })),
    requestAccess: vi.fn(async () => ({ address })),
    getNetworkDetails: vi.fn(async () => ({ network: 'TESTNET', networkUrl: 'https://horizon-testnet.stellar.org', networkPassphrase: TESTNET_PASSPHRASE })),
    signTransaction: vi.fn(),
    disconnect: vi.fn(async () => { connected = false; address = ''; return {}; }),
    WatchWalletChanges: FakeWatcher,
  };
  return {
    sdk: sdk as unknown as VarialWalletLifecycleSdk,
    switchTo(next: string) { address = next; connected = true; },
    disconnectMock: sdk.disconnect,
  };
}

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  FakeWatcher.instances = [];
  localStorage.clear();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => { root.unmount(); });
  container.remove();
  vi.unstubAllGlobals();
});

async function render(element: ReactElement) {
  await act(async () => { root.render(element); });
}

async function flush() {
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
}

function button(text: string): HTMLButtonElement {
  const match = [...container.querySelectorAll('button')].find((item) => item.textContent?.includes(text));
  if (!match) throw new Error(`Button not found: ${text}. Rendered: ${container.textContent}`);
  return match as HTMLButtonElement;
}

async function click(element: Element) {
  await act(async () => {
    if (element instanceof HTMLButtonElement || element instanceof HTMLInputElement) element.click();
    else element.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

describe('VARIAL wallet lifecycle', () => {
  it('disconnects, reconnects another account, and follows extension-managed switches', async () => {
    const fake = fakeSdk();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    await render(<VarialWalletProvider sdk={fake.sdk}><WalletConnectButton showAddress /></VarialWalletProvider>);

    await click(button('Connect VARIAL Wallet'));
    expect(container.textContent).toContain(ADDRESS_A);
    expect(FakeWatcher.instances).toHaveLength(1);

    fake.switchTo(ADDRESS_B);
    await act(async () => { FakeWatcher.instances[FakeWatcher.instances.length - 1]!.emit({ address: ADDRESS_B, network: 'TESTNET', networkPassphrase: TESTNET_PASSPHRASE }); });
    expect(container.textContent).toContain(ADDRESS_B);
    expect(container.textContent).not.toContain(ADDRESS_A);

    await click(container.querySelector('button[aria-label="Open VARIAL wallet menu"]')!);
    expect(container.textContent).toContain('Full wallet address');
    expect(container.textContent).toContain(ADDRESS_B);
    expect(button('Copy Address')).toBeTruthy();
    expect(button('Refresh wallet state')).toBeTruthy();
    expect(button('Disconnect')).toBeTruthy();
    await click(button('Copy Address'));
    expect(writeText).toHaveBeenCalledWith(ADDRESS_B);

    await click(button('Disconnect'));
    expect(fake.disconnectMock).toHaveBeenCalledOnce();
    expect(button('Connect VARIAL Wallet')).toBeTruthy();
    expect(container.textContent).not.toContain(ADDRESS_B);

    fake.switchTo(ADDRESS_C);
    await click(button('Connect VARIAL Wallet'));
    expect(container.textContent).toContain(ADDRESS_C);
  });

  it('clears the connected state when VARIAL leaves Testnet', async () => {
    const fake = fakeSdk();
    await render(<VarialWalletProvider sdk={fake.sdk}><WalletConnectButton /></VarialWalletProvider>);
    await click(button('Connect VARIAL Wallet'));

    await act(async () => { FakeWatcher.instances[FakeWatcher.instances.length - 1]!.emit({ address: ADDRESS_A, network: 'PUBLIC', networkPassphrase: PUBLIC_PASSPHRASE }); });
    expect(button('Connect VARIAL Wallet')).toBeTruthy();
    expect(container.textContent).toContain('VARIAL must use Stellar Testnet');
  });

  it('proves and persists the consumer wallet through the extensible adapter interface', async () => {
    localStorage.setItem(TOKEN_KEY, 'consumer-session');
    localStorage.setItem(USER_KEY, JSON.stringify({ id: 'consumer-one', role: 'consumer' }));
    const signedXdr = 'adapter-signed-test-envelope';
    let walletChange: Parameters<NonNullable<ConsumerWalletAdapter['watchWalletChanges']>>[0] | undefined;
    const adapter: ConsumerWalletAdapter = {
      id: 'Freighter-compatible',
      connect: async () => ({ address: ADDRESS_A, network: 'TESTNET', networkPassphrase: TESTNET_PASSPHRASE }),
      disconnect: vi.fn(async () => undefined),
      refresh: async () => null,
      signTransaction: vi.fn(async () => ({ signedXdr })),
      watchWalletChanges: (callback) => { walletChange = callback; return { stop: vi.fn() }; },
    };
    const calls: { path: string; method: string; body?: any }[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = String(input); const method = init?.method ?? 'GET';
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({ path, method, body });
      const payload = path.endsWith('/wallets/challenge') ? { unsignedXdr: 'server-issued-unsigned-xdr' }
        : path.endsWith('/wallets/verify') ? { wallet: { id: 'wallet-association-1' } }
          : { wallets: [{ id: 'wallet-association-1', connected: true, publicKey: ADDRESS_A }] };
      return new Response(JSON.stringify(payload), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }));
    await render(<VarialWalletProvider adapter={adapter}><WalletConnectButton showAddress /></VarialWalletProvider>);
    await click(button('Connect Freighter-compatible Wallet'));
    expect(adapter.signTransaction).toHaveBeenCalledWith('server-issued-unsigned-xdr', { address: ADDRESS_A, networkPassphrase: TESTNET_PASSPHRASE });
    expect(calls.find((call) => call.path.endsWith('/wallets/challenge'))?.body).toEqual({ publicKey: ADDRESS_A, network: 'testnet', adapter: 'Freighter-compatible' });
    expect(calls.find((call) => call.path.endsWith('/wallets/verify'))?.body).toEqual({ publicKey: ADDRESS_A, signedXdr });
    await act(async () => { walletChange?.({ address: ADDRESS_B, network: 'TESTNET', networkPassphrase: TESTNET_PASSPHRASE }); await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(container.textContent).toContain(ADDRESS_B);
    expect(calls.filter((call) => call.path.endsWith('/wallets/challenge'))).toHaveLength(2);
    expect([...calls].reverse().find((call) => call.path.endsWith('/wallets/verify'))?.body).toEqual({ publicKey: ADDRESS_B, signedXdr });
    await click(container.querySelector('button[aria-label="Open Freighter-compatible wallet menu"]')!);
    await click(button('Disconnect'));
    expect(calls.some((call) => call.path.endsWith('/wallets/wallet-association-1') && call.method === 'DELETE')).toBe(true);
    expect(adapter.disconnect).toHaveBeenCalledOnce();
  });
});
