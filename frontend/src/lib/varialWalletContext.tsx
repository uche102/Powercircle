import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { connectVarialWallet } from './varialWallet';

export interface VarialWalletConnection {
  address: string;
  network: 'TESTNET';
  networkPassphrase: string;
}

interface VarialWalletContextValue {
  wallet: VarialWalletConnection | null;
  connecting: boolean;
  connect: () => Promise<VarialWalletConnection>;
}

const VarialWalletContext = createContext<VarialWalletContextValue | null>(null);

/**
 * Keeps one public-wallet connection in sync across navigation, provider and
 * payment views. Only public key/network data is stored; never request secrets.
 */
export function VarialWalletProvider({ children }: { children: ReactNode }) {
  const [wallet, setWallet] = useState<VarialWalletConnection | null>(null);
  const [connecting, setConnecting] = useState(false);

  const connect = useCallback(async () => {
    setConnecting(true);
    try {
      const nextWallet = await connectVarialWallet();
      setWallet(nextWallet);
      return nextWallet;
    } catch (reason) {
      // A failed network check must not leave an older connection looking valid.
      setWallet(null);
      throw reason;
    } finally {
      setConnecting(false);
    }
  }, []);

  const value = useMemo(() => ({ wallet, connecting, connect }), [wallet, connecting, connect]);
  return <VarialWalletContext.Provider value={value}>{children}</VarialWalletContext.Provider>;
}

export function useVarialWallet() {
  const value = useContext(VarialWalletContext);
  if (!value) throw new Error('useVarialWallet must be used inside VarialWalletProvider');
  return value;
}
