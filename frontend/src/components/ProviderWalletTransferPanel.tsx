import { useEffect, useState } from 'react';
import { api, json } from '../lib/api';
import { reconcilePendingStellarPayment, submitSignedStellarPayment, type StellarSubmissionResult } from '../lib/stellarPayment';
import { TESTNET_PASSPHRASE, signVarialTransaction } from '../lib/varialWallet';
import { useVarialWallet } from '../lib/varialWalletContext';
import type { Payment, Provider } from '../lib/types';
import { WalletConnectButton } from './WalletConnectButton';

interface NgNEstimate {
  amountXlm: string;
  amountNgnEstimate: string;
  ngnPerXlm: string;
  demonstrationOnly: true;
}

interface PreparedTransfer {
  paymentId: string;
  unsignedXdr: string;
  txHash: string;
  network: 'testnet';
  networkPassphrase: string;
  payment: Payment;
  source: string;
  destination: string;
  asset: 'XLM';
  amount: string;
  memo: string;
  networkFee?: string;
}

const explorerUrl = (hash: string) => `https://stellar.expert/explorer/testnet/tx/${hash}`;
const formatNgnEstimate = (value: string) => {
  const [whole = '0', fractional = '00'] = value.split('.');
  return `₦${new Intl.NumberFormat('en-NG').format(Number(whole))}.${fractional.padEnd(2, '0').slice(0, 2)}`;
};

/** A listing-linked Testnet wallet transfer that does not invent NGN plan prices. */
export function ProviderWalletTransferPanel({ provider, onRefresh }: { provider: Provider; onRefresh: () => void }) {
  const { wallet } = useVarialWallet();
  const [amount, setAmount] = useState('');
  const [estimate, setEstimate] = useState<NgNEstimate | null>(null);
  const [prepared, setPrepared] = useState<PreparedTransfer | null>(null);
  const [reviewed, setReviewed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [hash, setHash] = useState('');

  useEffect(() => {
    let active = true;
    if (!/^\d+(?:\.\d{1,7})?$/.test(amount) || !Number.isFinite(Number(amount)) || Number(amount) <= 0) {
      setEstimate(null);
      return () => { active = false; };
    }
    const timer = window.setTimeout(() => {
      void api<NgNEstimate>('/payments/stellar/estimate', json({ amountXlm: amount }))
        .then((result) => { if (active) setEstimate(result); })
        .catch(() => { if (active) setEstimate(null); });
    }, 250);
    return () => { active = false; window.clearTimeout(timer); };
  }, [amount]);

  const prepare = async () => {
    if (!wallet) { setError('Connect Wallet before preparing a Testnet transfer.'); return; }
    setBusy(true); setError(''); setMessage(''); setHash('');
    try {
      const result = await api<PreparedTransfer>('/payments/stellar/prepare', json({
        providerId: provider.id, source: wallet.address, amountAsset: amount, paymentId: prepared?.paymentId,
      }));
      if (result.network !== 'testnet' || result.networkPassphrase !== TESTNET_PASSPHRASE
        || result.source !== wallet.address || result.payment.providerId !== provider.id
        || result.payment.planId || result.payment.amountNGN !== null) {
        throw new Error('The backend did not return the expected no-plan Stellar Testnet transfer. No signature was requested.');
      }
      setPrepared(result); setReviewed(false);
      setMessage('Unsigned Testnet transfer prepared. Review the recipient and amount before signing.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Transfer preparation failed. No transaction was signed.');
    } finally { setBusy(false); }
  };

  const signAndSubmit = async () => {
    if (!prepared || !wallet) { setError('Connect the same wallet used to prepare this transfer.'); return; }
    if (!reviewed) { setError('Review the complete destination and confirm before signing.'); return; }
    if (wallet.address !== prepared.source || wallet.networkPassphrase !== TESTNET_PASSPHRASE
      || prepared.network !== 'testnet' || prepared.networkPassphrase !== TESTNET_PASSPHRASE) {
      setError('The connected wallet or network changed. Reconnect and prepare the transfer again.'); return;
    }
    setBusy(true); setError(''); setHash('');
    try {
      const signed = await signVarialTransaction(prepared.unsignedXdr, {
        address: prepared.source, networkPassphrase: prepared.networkPassphrase,
      });
      setHash(prepared.txHash);
      const result: StellarSubmissionResult = await submitSignedStellarPayment(prepared.paymentId, signed.signedXdr);
      const actualHash = result.payment.stellarTxHash || result.txHash || prepared.txHash;
      setHash(actualHash);
      setPrepared((current) => current ? { ...current, payment: result.payment } : current);
      setMessage(result.message || `Testnet transfer status: ${result.payment.status}.`);
      onRefresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Transfer submission failed. Check payment records before retrying.');
    } finally { setBusy(false); }
  };

  const checkHorizon = async () => {
    if (!prepared) return;
    setBusy(true); setError('');
    try {
      const initial = await api<StellarSubmissionResult>(`/payments/${prepared.paymentId}/stellar/reconcile`, { method: 'POST' });
      const result = await reconcilePendingStellarPayment(initial);
      setPrepared((current) => current ? { ...current, payment: result.payment } : current);
      setHash(result.payment.stellarTxHash || result.txHash || hash);
      setMessage(result.message || `Horizon status: ${result.payment.status}.`);
      onRefresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Horizon status could not be checked.');
      setMessage('The status is not confirmed yet. Do not send another transfer while this one is unresolved.');
    } finally { setBusy(false); }
  };

  const startAnother = () => { setPrepared(null); setReviewed(false); setHash(''); setMessage(''); setError(''); setAmount(''); };
  const hasSubmittedHash = Boolean(prepared?.payment.stellarTxHash || hash);
  const unresolvedOutcome = Boolean(prepared && hasSubmittedHash && ['Pending', 'Submitted', 'Verification pending'].includes(prepared.payment.status));
  const terminalOutcome = Boolean(prepared && ['Verified', 'Failed', 'Refunded'].includes(prepared.payment.status));

  return <section className="mt-4 rounded-xl border border-slate-200 bg-white p-4" aria-label="Testnet transfer to configured provider recipient">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div><h3 className="text-sm font-bold text-forest-900">Testnet wallet transfer</h3><p className="mt-1 text-[11px] leading-4 text-slate-500">For this listing: {provider.name} · {provider.verification}</p></div>
      <span className="badge bg-emerald-100 text-emerald-800">Testnet only · XLM</span>
    </div>
    <p className="mt-2 text-xs leading-5 text-slate-600">Choose the XLM amount yourself. The backend routes this to the provider's configured Testnet wallet when available, or to the shared demo recipient if no provider wallet is configured. The exact recipient is shown below before signing. The provider-entered wallet address is not independently ownership-verified. The NGN figure below is only an estimate from a configurable demo rate—not live FX, a plan price, or naira settlement.</p>
    {provider.verification !== 'Verified (platform)' && <p className="mt-2 rounded-lg bg-amber-50 p-2 text-[11px] leading-4 text-amber-900">This listing is not verified by PowerCircle. The transfer is only associated with the selected listing; it does not verify the provider or prove service delivery.</p>}
    <div className="mt-3 flex flex-wrap items-end gap-3">
      <div className="min-w-40 flex-1"><label className="label" htmlFor={`transfer-amount-${provider.id}`}>Amount (XLM)</label><input id={`transfer-amount-${provider.id}`} className="input" type="number" inputMode="decimal" min="0.0000001" step="0.0000001" max="1000000000" value={amount} disabled={busy || Boolean(prepared)} onChange={(event) => setAmount(event.target.value)} placeholder="Enter an amount" />{estimate && <p className="mt-1 text-[11px] leading-4 text-slate-600" aria-live="polite">Indicative value: <strong>{formatNgnEstimate(estimate.amountNgnEstimate)}</strong> at ₦{estimate.ngnPerXlm} per XLM (demo rate).</p>}</div>
      <WalletConnectButton />
      {!prepared && <button type="button" className="btn-primary !py-2" disabled={busy || !wallet || !amount} onClick={() => { void prepare(); }}>{busy ? 'Preparing…' : 'Prepare Testnet transfer'}</button>}
      {prepared && !hasSubmittedHash && <button type="button" className="btn-ghost !py-2" disabled={busy} onClick={startAnother}>Start another</button>}
      {prepared && unresolvedOutcome && <button type="button" className="btn-primary !py-2" disabled={busy} onClick={() => { void checkHorizon(); }}>{busy ? 'Checking Horizon…' : 'Check Horizon status'}</button>}
      {prepared && terminalOutcome && <button type="button" className="btn-ghost !py-2" disabled={busy} onClick={startAnother}>Start another</button>}
    </div>
    {prepared && <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-3">
      <h4 className="text-xs font-bold uppercase tracking-wide text-slate-600">{hasSubmittedHash ? 'Horizon payment status' : 'Review before signing'}</h4>
      <dl className="mt-2 grid gap-2 text-[11px] leading-4 text-slate-600 sm:grid-cols-2">
        <div><dt className="font-bold">Provider listing</dt><dd>{provider.name} · {provider.verification}</dd></div>
        <div><dt className="font-bold">Network / asset</dt><dd>Stellar Testnet · {prepared.asset}</dd></div>
        <div><dt className="font-bold">Amount</dt><dd>{prepared.amount} XLM</dd></div>
        <div><dt className="font-bold">Estimated network fee</dt><dd>{prepared.networkFee ?? 'Provided by the Testnet backend'}</dd></div>
        <div className="sm:col-span-2"><dt className="font-bold">Consumer source</dt><dd className="break-all font-mono">{prepared.source}</dd></div>
        <div className="sm:col-span-2"><dt className="font-bold">Actual Testnet recipient</dt><dd className="break-all font-mono">{prepared.destination}</dd></div>
        <div className="sm:col-span-2"><dt className="font-bold">Memo</dt><dd className="break-all font-mono">{prepared.memo}</dd></div>
      </dl>
      {!hasSubmittedHash && <>
        <label className="mt-3 flex items-start gap-2 text-[11px] leading-4 text-slate-700"><input type="checkbox" className="mt-0.5 accent-forest-700" checked={reviewed} disabled={busy} onChange={(event) => setReviewed(event.target.checked)} /><span>I checked the full recipient, XLM amount and Testnet network. I understand that signing is not confirmed payment success and this does not create NGN settlement.</span></label>
        <button type="button" className="btn-primary mt-3 !py-2" disabled={busy || !reviewed} onClick={() => { void signAndSubmit(); }}>{busy ? 'Signing / checking…' : 'Sign with VARIAL'}</button>
      </>}
    </div>}
    {message && <p className="mt-3 rounded-lg bg-blue-50 p-2 text-xs leading-5 text-blue-900" role="status">{message}</p>}
    {hash && <p className="mt-2 break-all text-xs">Transaction: <a className="font-mono text-forest-700 underline" href={explorerUrl(hash)} target="_blank" rel="noreferrer">{hash} ↗</a></p>}
    {error && <p className="mt-3 rounded-lg bg-red-50 p-2 text-xs leading-5 text-red-700" role="alert">{error}</p>}
    {prepared?.payment.status && <p className="mt-2 text-[11px] text-slate-500">Record status: {prepared.payment.status}.{unresolvedOutcome ? ' Horizon is still resolving this Testnet transaction. Do not send another transfer while it is pending.' : ' Horizon confirms the chain transaction only; this is not proof of electricity delivery or naira settlement.'}</p>}
  </section>;
}
