import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import * as VarialSdk from '@stellar/varial-sdk';
import {
  connectVarialWallet,
  disconnectVarialWallet,
  getVarialWalletState,
  TESTNET_PASSPHRASE,
  type VarialWalletLifecycleSdk,
} from './varialWallet';

export interface VarialWalletConnection {
  address: string;
  network: 'TESTNET';
  networkPassphrase: string;
  adapter?: string;
}

export interface ConsumerWalletAdapter {
  id: string;
  connect(): Promise<VarialWalletConnection>;
  disconnect(): Promise<void>;
  refresh(): Promise<VarialWalletConnection | null>;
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

function createVarialAdapter(sdk: VarialWalletLifecycleSdk): ConsumerWalletAdapter {
  return {
    id: 'VARIAL',
    connect: () => connectVarialWallet(sdk),
    disconnect: () => disconnectVarialWallet(sdk),
    refresh: () => getVarialWalletState(sdk),
    watchWalletChanges: (callback) => {
      const watcher = new sdk.WatchWalletChanges(1000);
      const result = watcher.watch(callback);
      return { stop: () => watcher.stop(), ...(result.error ? { error: result.error.message } : {}) };
    },
  };
}

function assertTestnetConnection(wallet: VarialWalletConnection, adapterId: string): VarialWalletConnection {
  if (wallet.network.trim().toUpperCase() !== 'TESTNET' || wallet.networkPassphrase !== TESTNET_PASSPHRASE) {
    throw new Error('This wallet is not on Stellar Testnet. Switch networks in your wallet and try again.');
  }
  return { ...wallet, network: 'TESTNET', adapter: adapterId };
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

  const connect = useCallback(async () => {
    setConnecting(true);
    setError(null);
    try {
      const connected = await walletAdapter.connect();
      const nextWallet = assertTestnetConnection(connected, walletAdapter.id);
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
    try { await walletAdapter.disconnect(); }
    catch (reason) {
      const nextError = message(reason, 'VARIAL could not disconnect from this browser.');
      setError(nextError);
      throw reason;
    } finally { setDisconnecting(false); }
  }, [walletAdapter]);

  const refresh = useCallback(async () => {
    setConnecting(true);
    setError(null);
    try {
      const currentWallet = await walletAdapter.refresh();
      const nextWallet = currentWallet ? assertTestnetConnection(currentWallet, walletAdapter.id) : null;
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
        setWallet(null);
        setError(params.error?.message ? `Wallet connection changed: ${params.error.message}` : 'Wallet disconnected or no account is authorized.');
        return;
      }
      if (params.network.trim().toUpperCase() !== 'TESTNET' || params.networkPassphrase !== TESTNET_PASSPHRASE) {
        setWallet(null);
        setError('This wallet is not on Stellar Testnet. Switch networks and reconnect.');
        return;
      }
      if (wallet?.address === params.address && wallet.networkPassphrase === params.networkPassphrase) return;
      const changed = { address: params.address, network: 'TESTNET' as const, networkPassphrase: params.networkPassphrase, adapter: walletAdapter.id };
      setWallet(changed);
      setError(null);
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
