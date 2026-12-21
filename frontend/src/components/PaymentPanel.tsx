import { useState } from 'react';
import FreighterApi from '@stellar/freighter-api';
import { api, json, type ApiError } from '../lib/api';
import type { ConnectionRequest, Payment, PaymentStatus } from '../lib/types';

const TESTNET_PASSPHRASE = 'Test SDF Network ; September 2015';

interface Prepared {
  paymentId: string;
  unsignedXdr: string;
  txHash: string;
  networkPassphrase: string;
  payment: Payment;
  source: string;
  destination: string;
  asset: 'XLM';
  amount: string;
  memo: string;
}

interface SubmissionResult {
  payment: Payment;
  txHash?: string;
  explorerUrl?: string;
  verification?: PaymentStatus;
  message?: string;
}

export function PaymentPanel({ request, onRefresh }: { request: ConnectionRequest; onRefresh: () => void }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [messageKind, setMessageKind] = useState<'info' | 'success' | 'pending'>('info');
  const [error, setError] = useState('');
  const [xlmAmount, setXlmAmount] = useState('1');
  const [prepared, setPrepared] = useState<Prepared | null>(null);
  const [signedXdr, setSignedXdr] = useState<string | null>(null);
  const [reviewConfirmed, setReviewConfirmed] = useState(false);
  const [attemptStatus, setAttemptStatus] = useState<PaymentStatus | null>(null);
  const [explorerUrl, setExplorerUrl] = useState('');

  if (!['Accepted', 'Active'].includes(request.status)) return <div className="mt-4 rounded-xl bg-slate-50 p-3 text-xs leading-5 text-slate-500">Payment becomes available after the provider accepts the request. Acceptance alone does not confirm a physical connection.</div>;

  const resetAttempt = () => {
    setPrepared(null); setSignedXdr(null); setReviewConfirmed(false); setAttemptStatus(null);
    setExplorerUrl(''); setMessage(''); setError('');
  };

  const demoPayment = async () => {
    setBusy(true); setError(''); setMessage(''); setExplorerUrl('');
    try {
      const result = await api<{ payment: Payment }>('/payments/demo', json({ requestId: request.id }));
      setMessageKind('info');
      setMessage(`Demo record ${result.payment.id} created. No blockchain transaction or verified payment was made.`);
      onRefresh();
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Demo record failed.'); }
    finally { setBusy(false); }
  };

  const preparePayment = async () => {
    setBusy(true); setError(''); setMessage(''); setExplorerUrl(''); setSignedXdr(null); setReviewConfirmed(false); setAttemptStatus(null);
    try {
      let addressResult = await FreighterApi.getAddress();
      if (addressResult.error || !addressResult.address) addressResult = await FreighterApi.requestAccess();
      if (addressResult.error || !addressResult.address) throw new Error('Connect Freighter and allow account access to continue.');
      const network = await FreighterApi.getNetworkDetails();
      if (network.error || network.networkPassphrase !== TESTNET_PASSPHRASE) throw new Error('Freighter is not on Stellar Testnet. Switch networks before preparing a payment.');
      if (!/^\d+(\.\d{1,7})?$/.test(xlmAmount) || /^0+(\.0+)?$/.test(xlmAmount)) throw new Error('Enter a positive Testnet XLM amount with at most seven decimals.');
      const result = await api<Prepared>('/payments/stellar/prepare', json({ requestId: request.id, source: addressResult.address, amountAsset: xlmAmount, paymentId: prepared?.paymentId }));
      setPrepared(result); setAttemptStatus(result.payment.status);
      setMessageKind('info');
      setMessage('The backend prepared an unsigned transaction. Review every detail below; nothing has been signed or submitted yet.');
    } catch (reason) {
      const apiReason = reason as ApiError;
      setError(reason instanceof Error ? reason.message : apiReason.message || 'The payment could not be prepared.');
    } finally { setBusy(false); }
  };

  const runSubmission = async (envelope: string, alreadySigned: boolean) => {
    if (!prepared) return;
    setBusy(true); setError(''); setExplorerUrl('');
    let signedEnvelope = envelope;
    try {
      if (!alreadySigned) {
        const signed = await FreighterApi.signTransaction(prepared.unsignedXdr, { networkPassphrase: prepared.networkPassphrase, address: prepared.source });
        if (signed.error || !signed.signedTxXdr) throw new Error('Freighter did not return a signed transaction.');
        signedEnvelope = signed.signedTxXdr;
        setSignedXdr(signedEnvelope);
        setAttemptStatus('Submitted');
        setMessageKind('info');
        setMessage('Freighter returned a signed envelope. It is not submitted or verified yet; the backend will now submit and check Horizon.');
      }
      const result = await api<SubmissionResult>(`/payments/${prepared.paymentId}/stellar/submit`, json({ signedXdr: signedEnvelope }));
      setAttemptStatus(result.payment.status); setExplorerUrl(result.explorerUrl || '');
      setPrepared((current) => current ? { ...current, payment: result.payment } : current);
      if (result.payment.status === 'Verified') {
        setMessageKind('success');
        setMessage(`Stellar Testnet transaction independently verified: ${result.payment.stellarTxHash}. The Testnet value is simulated; this is not proof of electricity delivery or naira settlement.`);
        setPrepared(null); setSignedXdr(null); setReviewConfirmed(false);
      } else if (result.payment.status === 'Failed') {
        setMessageKind('pending'); setMessage(result.message || 'Horizon confirmed that the transaction failed. No verified payment was recorded.');
      } else {
        setMessageKind('pending');
        setMessage(result.message || 'The transaction outcome is not yet known. Check status or retry the same signed envelope; do not create a duplicate payment.');
      }
      onRefresh();
    } catch (reason) {
      const apiReason = reason as ApiError;
      setError(reason instanceof Error ? reason.message : apiReason.message || 'The payment could not be verified.');
      if (signedEnvelope) {
        setAttemptStatus((current) => current === 'Pending' ? 'Verification pending' : current);
        setMessageKind('pending');
        setMessage('The signing or submission outcome may be uncertain. Use Check status / retry with this same signed envelope, or reconcile from transaction history.');
      }
      onRefresh();
    } finally { setBusy(false); }
  };

  const terminal = attemptStatus === 'Verified' || attemptStatus === 'Failed' || attemptStatus === 'Refunded';
  const messageClass = messageKind === 'success' ? 'bg-emerald-50 text-emerald-800' : messageKind === 'pending' ? 'bg-amber-50 text-amber-800' : 'bg-slate-100 text-slate-700';

  return <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
    <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-xs font-bold uppercase tracking-wide text-slate-500">Payment demonstration</p><span className="text-[10px] font-semibold text-slate-400">Stellar Testnet · simulated value · optional</span></div>
    <p className="mt-2 text-xs leading-5 text-slate-500">Record a labelled demo entry or complete a Testnet XLM demonstration payment with Freighter. Testnet XLM is a simulated value; the naira plan price is a reference, not an automatic conversion or settlement.</p>
    <div className="mt-3 flex flex-col gap-2 sm:flex-row">
      <button className="btn-ghost !py-2" disabled={busy} onClick={demoPayment}>Record demo payment</button>
      {!prepared && <button className="btn-primary !py-2" disabled={busy} onClick={preparePayment}>{busy ? 'Connecting…' : 'Prepare Testnet payment'}</button>}
      {prepared && !terminal && <button className="btn-primary !py-2" disabled={busy || (!signedXdr && !reviewConfirmed)} onClick={() => runSubmission(signedXdr || prepared.unsignedXdr, Boolean(signedXdr))}>{busy ? 'Waiting for Horizon…' : signedXdr ? 'Check status / retry submission' : 'Sign with Freighter'}</button>}
      {prepared && terminal && <button className="btn-ghost !py-2" disabled={busy} onClick={resetAttempt}>Start a new payment</button>}
    </div>
    <div className="mt-3 flex items-center gap-2"><label className="text-xs font-semibold text-slate-500" htmlFor={`xlm-${request.id}`}>Testnet amount (XLM)</label><input id={`xlm-${request.id}`} className="input !w-28 !py-1.5" value={xlmAmount} disabled={busy || Boolean(prepared)} onChange={(event) => { setXlmAmount(event.target.value); resetAttempt(); }} /></div>
    <p className="mt-2 text-[11px] leading-4 text-amber-700">A funded Testnet consumer account and a provider-configured Testnet public destination are required. Demo providers start without one. Never enter a secret key here.</p>

    {prepared && <section className="mt-4 rounded-lg border border-slate-200 bg-white p-3" aria-label="Review Stellar transaction before signing">
      <div className="flex items-center justify-between gap-2"><h3 className="text-xs font-bold text-forest-900">Review before signing</h3>{attemptStatus && <span className="text-[10px] font-bold uppercase text-slate-500">{attemptStatus}</span>}</div>
      <dl className="mt-2 grid gap-2 text-[11px] leading-4 text-slate-600 sm:grid-cols-2">
        <div><dt className="font-bold text-slate-500">Plan / request</dt><dd>{prepared.payment.planName} · {request.id}</dd></div>
        <div><dt className="font-bold text-slate-500">Network / asset</dt><dd>Stellar Testnet · {prepared.asset}</dd></div>
        <div><dt className="font-bold text-slate-500">Amount</dt><dd className="font-mono">{prepared.amount} XLM</dd></div>
        <div><dt className="font-bold text-slate-500">Memo</dt><dd className="font-mono">{prepared.memo}</dd></div>
        <div className="sm:col-span-2"><dt className="font-bold text-slate-500">Consumer source</dt><dd className="break-all font-mono">{prepared.source}</dd></div>
        <div className="sm:col-span-2"><dt className="font-bold text-slate-500">Provider destination</dt><dd className="break-all font-mono">{prepared.destination}</dd></div>
        <div className="sm:col-span-2"><dt className="font-bold text-slate-500">Prepared transaction hash</dt><dd className="break-all font-mono">{prepared.txHash}</dd></div>
      </dl>
      {!signedXdr && <label className="mt-3 flex items-start gap-2 text-xs leading-5 text-slate-700"><input type="checkbox" className="mt-1 accent-forest-700" checked={reviewConfirmed} onChange={(event) => setReviewConfirmed(event.target.checked)} /><span>I reviewed the source, destination, XLM asset, amount, memo, plan and Testnet network. I understand that Freighter signing alone is not payment success.</span></label>}
      {signedXdr && <p className="mt-3 text-[11px] leading-4 text-amber-700">A signed envelope exists in this browser session. Retrying submits or reconciles that same hash; it does not create a new payment.</p>}
    </section>}

    {message && <p className={`mt-3 rounded-lg p-3 text-xs leading-5 ${messageClass}`} role="status">{message}{explorerUrl && <a href={explorerUrl} target="_blank" rel="noreferrer" className="ml-2 font-bold underline">View transaction ↗</a>}</p>}
    {error && <p className="mt-3 rounded-lg bg-red-50 p-3 text-xs leading-5 text-red-700" role="alert">{error}</p>}
  </div>;
}
