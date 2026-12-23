import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import * as VarialSdk from '@stellar/varial-sdk';
import { api, json, TOKEN_KEY, USER_KEY } from './api';
import {
  connectVarialWallet,
  disconnectVarialWallet,
  getVarialWalletState,
  signVarialTransaction,
  TESTNET_PASSPHRASE,
  type VarialWalletLifecycleSdk,
} from './varialWallet';

export interface VarialWalletConnection {
  address: string;
  network: 'TESTNET';
  networkPassphrase: string;
  adapter?: string;
  associationId?: string;
}

export interface ConsumerWalletAdapter {
  id: string;
  connect(): Promise<VarialWalletConnection>;
  disconnect(): Promise<void>;
  refresh(): Promise<VarialWalletConnection | null>;
  signTransaction(transactionXdr: string, options: { address: string; networkPassphrase: string }): Promise<{ signedXdr: string }>;
  watchWalletChanges?(callback: (params: { address: string; network: string; networkPassphrase: string; error?: { message: string } }) => void): { stop: () => void; error?: string };
}

interface VarialWalletContextValue {
  adapterId: string;
  wallet: VarialWalletConnection | null;
  connecting: boolean;
  disconnecting: boolean;
  error: string | null;
  connect: () => Promise<VarialWalletConnection>;
  disconnect: () => Promise<void>;
  refresh: () => Promise<VarialWalletConnection | null>;
}

const VarialWalletContext = createContext<VarialWalletContextValue | null>(null);
const defaultSdk = VarialSdk as VarialWalletLifecycleSdk;

function message(reason: unknown, fallback: string) {
  return reason instanceof Error && reason.message ? reason.message : fallback;
}

function isConsumerSession(): boolean {
  if (!localStorage.getItem(TOKEN_KEY)) return false;
  try { return JSON.parse(localStorage.getItem(USER_KEY) ?? '{}').role === 'consumer'; } catch { return false; }
}

function createVarialAdapter(sdk: VarialWalletLifecycleSdk): ConsumerWalletAdapter {
  return {
    id: 'VARIAL',
    connect: () => connectVarialWallet(sdk),
    disconnect: () => disconnectVarialWallet(sdk),
    refresh: () => getVarialWalletState(sdk),
    signTransaction: (xdr, options) => signVarialTransaction(xdr, options, sdk),
    watchWalletChanges: (callback) => {
      const watcher = new sdk.WatchWalletChanges(1000);
      const result = watcher.watch(callback);
      return { stop: () => watcher.stop(), ...(result.error ? { error: result.error.message } : {}) };
    },
  };
}

async function persistConsumerWallet(wallet: VarialWalletConnection, adapter: ConsumerWalletAdapter): Promise<VarialWalletConnection> {
  if (!isConsumerSession()) return wallet;
  const challenge = await api<{ unsignedXdr: string }>('/wallets/challenge', json({ publicKey: wallet.address, network: 'testnet', adapter: adapter.id }));
  const signed = await adapter.signTransaction(challenge.unsignedXdr, { address: wallet.address, networkPassphrase: wallet.networkPassphrase });
  const result = await api<{ wallet: { id: string } }>('/wallets/verify', json({ publicKey: wallet.address, signedXdr: signed.signedXdr }));
  return { ...wallet, adapter: adapter.id, associationId: result.wallet.id };
}

async function disconnectConsumerAssociation(associationId?: string): Promise<void> {
  if (!associationId || !isConsumerSession()) return;
  await api(`/wallets/${encodeURIComponent(associationId)}`, { method: 'DELETE' });
}

/**
 * Keeps one public-wallet connection in sync across navigation, provider and
 * payment views. Only public key/network data is stored; never request secrets.
 * VARIAL 7 exposes disconnect and address/network watching, not a switch API.
 */
export function VarialWalletProvider({ children, sdk = defaultSdk, adapter }: { children: ReactNode; sdk?: VarialWalletLifecycleSdk; adapter?: ConsumerWalletAdapter }) {
  const walletAdapter = useMemo(() => adapter ?? createVarialAdapter(sdk), [adapter, sdk]);
  const [wallet, setWallet] = useState<VarialWalletConnection | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const watcherRef = useRef<{ stop: () => void } | null>(null);
  const pendingWalletSwitchRef = useRef<string | null>(null);

  const connect = useCallback(async () => {
    setConnecting(true);
    setError(null);
    try {
      const connected = await walletAdapter.connect();
      const nextWallet = await persistConsumerWallet({ ...connected, adapter: walletAdapter.id }, walletAdapter);
      setWallet(nextWallet);
      return nextWallet;
    } catch (reason) {
      // A failed network check must not leave an older connection looking valid.
      setWallet(null);
      const nextError = message(reason, 'VARIAL could not be connected. Please try again.');
      setError(nextError);
      throw reason;
    } finally {
      setConnecting(false);
    }
  }, [walletAdapter]);

  const disconnect = useCallback(async () => {
    watcherRef.current?.stop();
    watcherRef.current = null;
    // Clear application state immediately; a later extension error must not
    // leave a stale connected address visible in any view.
    setWallet(null);
    setError(null);
    setDisconnecting(true);
    let failure: unknown;
    try {
      await disconnectConsumerAssociation(wallet?.associationId);
    } catch (reason) { failure = reason; }
    try { await walletAdapter.disconnect(); }
    catch (reason) { failure ??= reason; }
    finally { setDisconnecting(false); }
    if (failure) {
      const nextError = message(failure, 'VARIAL or the PowerCircle wallet association could not disconnect.');
      setError(nextError);
      throw failure;
    }
  }, [walletAdapter, wallet?.associationId]);

  const refresh = useCallback(async () => {
    setConnecting(true);
    setError(null);
    try {
      const currentWallet = await walletAdapter.refresh();
      let nextWallet: VarialWalletConnection | null = currentWallet;
      if (currentWallet && isConsumerSession()) {
        const { wallets } = await api<{ wallets: { id: string; publicKey: string; connected: boolean }[] }>('/wallets');
        const association = wallets.find((item) => item.connected && item.publicKey === currentWallet.address);
        nextWallet = association ? { ...currentWallet, adapter: walletAdapter.id, associationId: association.id } : null;
      }
      setWallet(nextWallet);
      if (!nextWallet) setError('VARIAL is not connected to this site. Connect to continue.');
      return nextWallet;
    } catch (reason) {
      setWallet(null);
      const nextError = message(reason, 'Could not refresh the VARIAL connection.');
      setError(nextError);
      throw reason;
    } finally {
      setConnecting(false);
    }
  }, [walletAdapter]);

  useEffect(() => {
    if (!wallet) return;
    let active = true;
    const onChange = (params: { address: string; network: string; networkPassphrase: string; error?: { message: string } }) => {
      if (!active) return;
      if (params.error || !params.address) {
        void disconnectConsumerAssociation(wallet.associationId).catch(() => undefined);
        setWallet(null);
        setError(params.error?.message ? `VARIAL connection changed: ${params.error.message}` : 'VARIAL disconnected or no account is authorized.');
        return;
      }
      if (params.network.trim().toUpperCase() !== 'TESTNET' || params.networkPassphrase !== TESTNET_PASSPHRASE) {
        void disconnectConsumerAssociation(wallet.associationId).catch(() => undefined);
        setWallet(null);
        setError('VARIAL must use Stellar Testnet. Switch VARIAL to Testnet before making a payment.');
        return;
      }
      if (wallet?.address === params.address && wallet.networkPassphrase === params.networkPassphrase) return;
      const changed = { address: params.address, network: 'TESTNET' as const, networkPassphrase: params.networkPassphrase, adapter: walletAdapter.id };
      if (isConsumerSession()) {
        if (pendingWalletSwitchRef.current === params.address) return;
        pendingWalletSwitchRef.current = params.address;
        // A changed extension account is a new ownership claim. Do not treat
        // it as linked until the server-issued Testnet challenge is signed.
        void persistConsumerWallet(changed, walletAdapter).then((linked) => {
          if (active) { setWallet(linked); setError(null); }
        }).catch((reason) => {
          if (active) {
            setWallet(null);
            setError(message(reason, 'Could not prove ownership of the switched wallet. Reconnect and try again.'));
          }
        }).finally(() => {
          if (pendingWalletSwitchRef.current === params.address) pendingWalletSwitchRef.current = null;
        });
      } else {
        setWallet(changed);
        setError(null);
      }
    };

    const watcher = walletAdapter.watchWalletChanges?.(onChange);
    if (!watcher) return () => { active = false; };
    watcherRef.current = watcher;
    if (watcher.error) { setWallet(null); setError(`Could not watch ${walletAdapter.id} account changes. Reconnect the wallet.`); watcher.stop(); }
    return () => {
      active = false;
      watcher.stop();
      if (watcherRef.current === watcher) watcherRef.current = null;
    };
  }, [walletAdapter, wallet?.address, wallet?.networkPassphrase]);

  const value = useMemo(() => ({
    adapterId: walletAdapter.id, wallet, connecting, disconnecting, error, connect, disconnect, refresh,
  }), [walletAdapter.id, wallet, connecting, disconnecting, error, connect, disconnect, refresh]);
  return <VarialWalletContext.Provider value={value}>{children}</VarialWalletContext.Provider>;
}

export function useVarialWallet() {
  const value = useContext(VarialWalletContext);
  if (!value) throw new Error('useVarialWallet must be used inside VarialWalletProvider');
  return value;
}
