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
}

interface VarialWalletContextValue {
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

/**
 * Keeps one public-wallet connection in sync across navigation, provider and
 * payment views. Only public key/network data is stored; never request secrets.
 * VARIAL 7 exposes disconnect and address/network watching, not a switch API.
 */
export function VarialWalletProvider({ children, sdk = defaultSdk }: { children: ReactNode; sdk?: VarialWalletLifecycleSdk }) {
  const [wallet, setWallet] = useState<VarialWalletConnection | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const watcherRef = useRef<{ stop: () => void } | null>(null);

  const connect = useCallback(async () => {
    setConnecting(true);
    setError(null);
    try {
      const nextWallet = await connectVarialWallet(sdk);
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
  }, [sdk]);

  const disconnect = useCallback(async () => {
    watcherRef.current?.stop();
    watcherRef.current = null;
    // Clear application state immediately; a later extension error must not
    // leave a stale connected address visible in any view.
    setWallet(null);
    setError(null);
    setDisconnecting(true);
    try {
      await disconnectVarialWallet(sdk);
    } catch (reason) {
      const nextError = message(reason, 'VARIAL could not disconnect this site.');
      setError(nextError);
      throw reason;
    } finally {
      setDisconnecting(false);
    }
  }, [sdk]);

  const refresh = useCallback(async () => {
    setConnecting(true);
    setError(null);
    try {
      const nextWallet = await getVarialWalletState(sdk);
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
  }, [sdk]);

  useEffect(() => {
    if (!wallet) return;
    let active = true;
    const watcher = new sdk.WatchWalletChanges(1000);
    watcherRef.current = watcher;

    const onChange = (params: { address: string; network: string; networkPassphrase: string; error?: { message: string } }) => {
      if (!active) return;
      if (params.error || !params.address) {
        setWallet(null);
        setError(params.error?.message ? `VARIAL connection changed: ${params.error.message}` : 'VARIAL disconnected or no account is authorized.');
        return;
      }
      if (params.network.trim().toUpperCase() !== 'TESTNET' || params.networkPassphrase !== TESTNET_PASSPHRASE) {
        setWallet(null);
        setError('VARIAL must use Stellar Testnet. Switch VARIAL to Testnet before making a payment.');
        return;
      }
      setWallet((current) => {
        if (current?.address === params.address && current.networkPassphrase === params.networkPassphrase) return current;
        // An extension-managed account switch is reflected here. No invented
        // switch method is needed; signing still verifies the current account.
        return { address: params.address, network: 'TESTNET', networkPassphrase: params.networkPassphrase };
      });
      setError(null);
    };

    const result = watcher.watch(onChange);
    if (result.error) {
      setWallet(null);
      setError('Could not watch VARIAL account changes. Reconnect the wallet.');
      watcher.stop();
    }

    return () => {
      active = false;
      watcher.stop();
      if (watcherRef.current === watcher) watcherRef.current = null;
    };
  }, [sdk, wallet?.address, wallet?.networkPassphrase]);

  const value = useMemo(() => ({
    wallet, connecting, disconnecting, error, connect, disconnect, refresh,
  }), [wallet, connecting, disconnecting, error, connect, disconnect, refresh]);
  return <VarialWalletContext.Provider value={value}>{children}</VarialWalletContext.Provider>;
}

export function useVarialWallet() {
  const value = useContext(VarialWalletContext);
  if (!value) throw new Error('useVarialWallet must be used inside VarialWalletProvider');
  return value;
}
