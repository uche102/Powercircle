import { useEffect, useRef, useState } from 'react';
import { ApiError } from '../lib/api';
import { useVarialWallet } from '../lib/varialWalletContext';

function errorMessage(reason: unknown) {
  return reason instanceof Error ? reason.message : 'Wallet could not be connected. Please try again.';
}

function shortAddress(address: string) {
  return address.length > 14 ? `${address.slice(0, 6)}…${address.slice(-4)}` : address;
}

/** A compact, reusable public-key-only VARIAL wallet control. */
export function WalletConnectButton({ showAddress = false }: { showAddress?: boolean }) {
  const { adapterId, wallet, connecting, disconnecting, error: walletError, connect, disconnect, refresh } = useVarialWallet();
  const [error, setError] = useState('');
  const [errorReference, setErrorReference] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const close = (event: MouseEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) setMenuOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', escape);
    };
  }, [menuOpen]);

  useEffect(() => {
    setMenuOpen(false);
    setCopied(false);
  }, [wallet?.address]);

  const clearError = () => { setError(''); setErrorReference(''); };
  const captureError = (reason: unknown) => {
    setError(errorMessage(reason));
    setErrorReference(reason instanceof ApiError ? reason.referenceId ?? '' : '');
  };

  const connectWallet = async () => {
    clearError();
    setMenuOpen(false);
    try { await connect(); }
    catch (reason) { captureError(reason); }
  };

  const refreshWallet = async () => {
    clearError();
    setMenuOpen(false);
    try { await refresh(); }
    catch (reason) { captureError(reason); }
  };

  const disconnectWallet = async () => {
    clearError();
    setMenuOpen(false);
    try { await disconnect(); }
    catch (reason) { captureError(reason); }
  };

  const copyAddress = async () => {
    if (!wallet) return;
    clearError();
    try {
      if (!navigator.clipboard) throw new Error('Clipboard access is unavailable.');
      await navigator.clipboard.writeText(wallet.address);
      setCopied(true);
    } catch (reason) {
      captureError(reason instanceof Error ? reason : new Error('Could not copy the address.'));
    }
  };

  if (wallet) {
    return <div className="relative min-w-0" ref={menuRef}>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          className="inline-flex min-w-0 items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-left text-xs font-bold text-emerald-900 shadow-sm hover:bg-emerald-100"
          aria-label={`Open ${adapterId} wallet menu`}
          aria-expanded={menuOpen}
          aria-haspopup="menu"
          onClick={() => setMenuOpen((open) => !open)}
        >
          <span>{adapterId}</span>
          <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-emerald-800">Testnet</span>
          <span className="font-mono text-[11px] font-semibold" title={wallet.address}>{shortAddress(wallet.address)}</span>
        </button>
        {showAddress && <span className="text-[11px] font-semibold text-emerald-700">Connected</span>}
      </div>

      {menuOpen && <div role="menu" aria-label={`${adapterId} wallet actions`} className="absolute right-0 z-50 mt-2 w-72 max-w-[calc(100vw-2rem)] rounded-xl border border-slate-200 bg-white p-3 shadow-xl">
        <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">Full wallet address</p>
        <p className="mt-1 break-all font-mono text-[11px] leading-4 text-slate-700">{wallet.address}</p>
        <div className="mt-3 flex flex-col gap-1">
          <button type="button" role="menuitem" className="rounded-lg px-3 py-2 text-left text-xs font-bold text-slate-700 hover:bg-slate-50" onClick={() => { void copyAddress(); }}>
            {copied ? 'Address copied' : 'Copy Address'}
          </button>
          <button type="button" role="menuitem" className="rounded-lg px-3 py-2 text-left text-xs font-bold text-slate-700 hover:bg-slate-50" disabled={connecting} onClick={() => { void connectWallet(); }}>
            {connecting ? `Checking ${adapterId}…` : `Reconnect / switch in ${adapterId}`}
          </button>
          <button type="button" role="menuitem" className="rounded-lg px-3 py-2 text-left text-xs font-bold text-slate-700 hover:bg-slate-50" disabled={connecting} onClick={() => { void refreshWallet(); }}>
            {connecting ? 'Refreshing…' : 'Refresh wallet state'}
          </button>
          <button type="button" role="menuitem" className="rounded-lg px-3 py-2 text-left text-xs font-bold text-red-700 hover:bg-red-50" disabled={disconnecting} onClick={() => { void disconnectWallet(); }}>
            {disconnecting ? 'Disconnecting…' : 'Disconnect'}
          </button>
        </div>
        <p className="mt-2 px-3 text-[10px] leading-4 text-slate-400">Stellar Testnet only. Switch accounts in your wallet; this page refreshes automatically.</p>
      </div>}
      {showAddress && <p className="mt-2 break-all font-mono text-[10px] leading-4 text-emerald-700">{wallet.address}</p>}
      {(error || walletError) && <div className="mt-2 max-w-72 text-[11px] leading-4 text-red-600" role="alert"><p>{error || walletError}</p>{errorReference && <p className="mt-1 text-slate-500">Reference: <code className="select-all font-mono">{errorReference}</code></p>}</div>}
    </div>;
  }

  return <div className="min-w-0">
    <button type="button" className="btn-primary !px-4 !py-2 !text-xs" disabled={connecting} onClick={() => { void connectWallet(); }}>
      {connecting ? 'Connecting wallet…' : 'Connect Wallet'}
    </button>
    {(error || walletError) && <div className="mt-2 max-w-72 text-[11px] leading-4 text-red-600" role="alert"><p>{error || walletError}</p>{errorReference && <p className="mt-1 text-slate-500">Reference: <code className="select-all font-mono">{errorReference}</code></p>}</div>}
  </div>;
}
