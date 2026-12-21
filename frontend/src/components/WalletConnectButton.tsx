import { useState } from 'react';
import { useVarialWallet } from '../lib/varialWalletContext';

function errorMessage(reason: unknown) {
  return reason instanceof Error ? reason.message : 'VARIAL could not be connected. Please try again.';
}

/** An explicit, public-key-only VARIAL connection action for consumers. */
export function WalletConnectButton({ showAddress = false }: { showAddress?: boolean }) {
  const { wallet, connecting, connect } = useVarialWallet();
  const [error, setError] = useState('');

  const connectWallet = async () => {
    setError('');
    try { await connect(); }
    catch (reason) { setError(errorMessage(reason)); }
  };

  if (wallet) {
    if (showAddress) return <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4" aria-label="VARIAL wallet connected">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-bold text-emerald-900">VARIAL connected</p>
        <span className="badge bg-emerald-100 text-emerald-800">Stellar Testnet</span>
      </div>
      <p className="mt-3 text-[11px] font-semibold uppercase tracking-wide text-emerald-700">Wallet address</p>
      <p className="mt-1 break-all font-mono text-xs leading-5 text-emerald-900">{wallet.address}</p>
      <p className="mt-2 text-[11px] leading-4 text-emerald-700">Network: Stellar Testnet. Connecting does not sign or submit a transaction.</p>
      <button type="button" className="mt-3 text-xs font-bold text-emerald-800 underline" disabled={connecting} onClick={() => { void connectWallet(); }}>{connecting ? 'Checking VARIAL…' : 'Use another VARIAL wallet'}</button>
      {error && <p className="mt-2 text-[11px] leading-4 text-red-600" role="alert">{error}</p>}
    </div>;
    return <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs" aria-label="VARIAL wallet connected">
      <p className="font-bold text-emerald-900">VARIAL · Stellar Testnet</p>
      <p className="mt-1 max-w-56 break-all font-mono text-[10px] leading-4 text-emerald-700">{wallet.address}</p>
    </div>;
  }

  return <div className="min-w-0">
    <button type="button" className="btn-primary !px-4 !py-2 !text-xs" disabled={connecting} onClick={() => { void connectWallet(); }}>
      {connecting ? 'Connecting VARIAL…' : 'Connect VARIAL Wallet'}
    </button>
    {error && <p className="mt-2 max-w-72 text-[11px] leading-4 text-red-600" role="alert">{error}</p>}
  </div>;
}
