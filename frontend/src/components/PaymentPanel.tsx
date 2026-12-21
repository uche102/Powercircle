import { useState } from 'react';
import { api, json } from '../lib/api';
import { submitSignedStellarPayment, type StellarSubmissionResult } from '../lib/stellarPayment';
import { TESTNET_PASSPHRASE, signVarialTransaction } from '../lib/varialWallet';
import { useVarialWallet } from '../lib/varialWalletContext';
import type { ConnectionRequest, Payment, PaymentStatus } from '../lib/types';
import { WalletConnectButton } from './WalletConnectButton';

interface Prepared {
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
}

type PaymentPhase = 'idle' | 'review' | 'signing' | 'submitting' | 'pending' | 'verified' | 'failed';
type MessageKind = 'info' | 'success' | 'pending' | 'error';

const explorerUrlFor = (hash: string) => `https://stellar.expert/explorer/testnet/tx/${hash}`;
const errorMessage = (reason: unknown, fallback: string) => {
  if (reason instanceof Error) return reason.message;
  if (typeof reason === 'object' && reason && 'message' in reason && typeof reason.message === 'string') return reason.message;
  return fallback;
};

export function PaymentPanel({ request, onRefresh }: { request: ConnectionRequest; onRefresh: () => void }) {
  const { wallet, connecting: walletConnecting } = useVarialWallet();
  const [busy, setBusy] = useState(false);
  const [phase, setPhase] = useState<PaymentPhase>('idle');
  const [message, setMessage] = useState('');
  const [messageKind, setMessageKind] = useState<MessageKind>('info');
  const [error, setError] = useState('');
  const [xlmAmount, setXlmAmount] = useState('1');
  const [prepared, setPrepared] = useState<Prepared | null>(null);
  const [signedXdr, setSignedXdr] = useState<string | null>(null);
  const [reviewConfirmed, setReviewConfirmed] = useState(false);
  const [attemptStatus, setAttemptStatus] = useState<PaymentStatus | null>(null);
  const [transactionHash, setTransactionHash] = useState('');
  const [explorerUrl, setExplorerUrl] = useState('');

  if (!['Accepted', 'Active'].includes(request.status)) return <div className="mt-4 rounded-xl bg-slate-50 p-3 text-xs leading-5 text-slate-500">Payment becomes available after the provider accepts the request. Acceptance alone does not confirm a physical connection.</div>;

  const resetAttempt = () => {
    setPrepared(null); setSignedXdr(null); setReviewConfirmed(false); setAttemptStatus(null);
    setPhase('idle'); setTransactionHash(''); setExplorerUrl(''); setMessage(''); setError('');
  };

  const demoPayment = async () => {
    setBusy(true); setError(''); setMessage('');
    try {
      const result = await api<{ payment: Payment }>('/payments/demo', json({ requestId: request.id }));
      setMessageKind('info');
      setMessage(`Demo record ${result.payment.id} created. No blockchain transaction or verified payment was made.`);
      onRefresh();
    } catch (reason) {
      setMessageKind('error');
      setMessage('The demo record could not be created. No blockchain transaction was submitted.');
      setError(errorMessage(reason, 'Demo record failed.'));
    } finally { setBusy(false); }
  };

  const preparePayment = async () => {
    if (!wallet) {
      setMessageKind('error');
      setMessage('Connect VARIAL Wallet before preparing a Testnet payment.');
      return;
    }
    if (!/^\d+(\.\d{1,7})?$/.test(xlmAmount) || /^0+(\.0+)?$/.test(xlmAmount)) {
      setMessageKind('error');
      setMessage('Enter a positive Testnet XLM amount with at most seven decimals.');
      return;
    }

    setBusy(true); setError(''); setMessage(''); setExplorerUrl(''); setTransactionHash('');
    setSignedXdr(null); setReviewConfirmed(false); setAttemptStatus(null); setPhase('idle');
    try {
      const result = await api<Prepared>('/payments/stellar/prepare', json({
        requestId: request.id,
        source: wallet.address,
        amountAsset: xlmAmount,
        paymentId: prepared?.paymentId,
      }));
      // The API remains authoritative, but the browser also refuses to review or
      // sign a response that is not explicitly for this Testnet wallet/source.
      if (result.network !== 'testnet' || result.networkPassphrase !== TESTNET_PASSPHRASE || result.source !== wallet.address) {
        throw new Error('The prepared transaction does not match this Stellar Testnet wallet. No signature was requested.');
      }
      setPrepared(result); setAttemptStatus(result.payment.status); setPhase('review');
      setMessageKind('info');
      setMessage('The backend prepared an unsigned transaction. Review every detail below; nothing has been signed or submitted yet.');
    } catch (reason) {
      setPhase('idle'); setMessageKind('error');
      setMessage('The payment could not be prepared. No transaction was signed or submitted.');
      setError(errorMessage(reason, 'The payment could not be prepared.'));
    } finally { setBusy(false); }
  };

  const runSubmission = async (envelope: string, alreadySigned: boolean) => {
    if (!prepared) return;
    if (!wallet || wallet.address !== prepared.source || wallet.networkPassphrase !== TESTNET_PASSPHRASE || prepared.network !== 'testnet' || prepared.networkPassphrase !== TESTNET_PASSPHRASE) {
      setMessageKind('error');
      setMessage('Reconnect the same VARIAL Testnet wallet used for preparation. No signature was requested.');
      return;
    }
    if (!alreadySigned && !reviewConfirmed) {
      setMessageKind('error');
      setMessage('Confirm the transaction review before requesting a VARIAL signature.');
      return;
    }

    setBusy(true); setError('');
    let signedEnvelope = alreadySigned ? envelope : '';
    try {
      if (!alreadySigned) {
        setPhase('signing'); setMessageKind('info');
        setMessage('Waiting for VARIAL to sign the reviewed transaction. Nothing has been submitted yet.');
        const signed = await signVarialTransaction(prepared.unsignedXdr, {
          networkPassphrase: prepared.networkPassphrase,
          address: prepared.source,
        });
        signedEnvelope = signed.signedXdr;
        setSignedXdr(signedEnvelope);
        // The prepared hash is known before submission. Keep it visible while
        // the backend submits and independently checks canonical Horizon state.
        setTransactionHash(prepared.txHash);
        setExplorerUrl(explorerUrlFor(prepared.txHash));
      }

      setPhase('submitting'); setAttemptStatus('Submitted'); setMessageKind('info');
      setMessage('The signed envelope was created in VARIAL. It is being submitted to Stellar Testnet and checked with Horizon; signing alone is not payment success.');
      const result: StellarSubmissionResult = await submitSignedStellarPayment(prepared.paymentId, signedEnvelope);
      const hash = result.payment.stellarTxHash || result.txHash || prepared.txHash;
      if (hash) {
        setTransactionHash(hash);
        // Always construct a Testnet link from the backend-recorded hash. A
        // pending response may not include explorerUrl from the API.
        setExplorerUrl(explorerUrlFor(hash));
      }
      setAttemptStatus(result.payment.status);
      setPrepared((current) => current ? { ...current, payment: result.payment } : current);

      if (result.payment.status === 'Verified') {
        setPhase('verified'); setMessageKind('success');
        setMessage(`Stellar Testnet transaction independently verified: ${hash || prepared.txHash}. The Testnet value is simulated; this is not proof of electricity delivery or naira settlement.`);
      } else if (result.payment.status === 'Failed') {
        setPhase('failed'); setMessageKind('error');
        setMessage(`Stellar Testnet transaction failed: ${hash || prepared.txHash}. No verified payment was recorded.`);
      } else {
        setPhase('pending'); setMessageKind('pending');
        setMessage(result.message || 'The transaction outcome is not yet known. Check status or retry the same signed envelope; do not create a duplicate payment.');
      }
      onRefresh();
    } catch (reason) {
      const detail = errorMessage(reason, 'The payment could not be verified.');
      setError(detail);
      if (signedEnvelope) {
        setPhase('pending'); setMessageKind('pending');
        setAttemptStatus((current) => current === 'Pending' ? 'Verification pending' : current);
        setTransactionHash((current) => current || prepared.txHash);
        setExplorerUrl((current) => current || explorerUrlFor(prepared.txHash));
        setMessage('The signing or submission outcome may be uncertain. Use Check status / retry with this same signed envelope, or reconcile from transaction history. Do not create a duplicate payment.');
      } else {
        setPhase('review'); setMessageKind('error');
        setMessage('VARIAL signing was not completed. No transaction was submitted.');
      }
      onRefresh();
    } finally { setBusy(false); }
  };

  const terminal = phase === 'verified' || phase === 'failed' || attemptStatus === 'Refunded';
  const messageClass = messageKind === 'success' ? 'bg-emerald-50 text-emerald-800'
    : messageKind === 'pending' ? 'bg-amber-50 text-amber-800'
      : messageKind === 'error' ? 'bg-red-50 text-red-800' : 'bg-slate-100 text-slate-700';
  const phaseLabel = phase === 'signing' ? 'Waiting for VARIAL signature'
    : phase === 'submitting' ? 'Submitting & checking Horizon'
      : attemptStatus || (prepared ? 'Review required' : 'Not prepared');

  return <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
    <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-xs font-bold uppercase tracking-wide text-slate-500">Payment demonstration</p><span className="text-[10px] font-semibold text-slate-400">Stellar Testnet · simulated value · optional</span></div>
    <p className="mt-2 text-xs leading-5 text-slate-500">Record a labelled demo entry or complete a Testnet XLM demonstration payment with VARIAL. Testnet XLM is a simulated value; the naira plan price is a reference, not an automatic conversion or settlement.</p>

    <section className="mt-4" aria-label="VARIAL wallet connection"><WalletConnectButton showAddress /></section>
    {!wallet && <p className="mt-2 text-[11px] leading-4 text-amber-700">Connect VARIAL Wallet to enable preparation. The wallet must use Stellar Testnet.</p>}

    <div className="mt-3 flex flex-col gap-2 sm:flex-row">
      <button className="btn-ghost !py-2" disabled={busy || walletConnecting || Boolean(prepared)} onClick={demoPayment}>Record demo payment</button>
      {!prepared && <button className="btn-primary !py-2" disabled={busy || walletConnecting || !wallet} onClick={preparePayment}>{busy ? 'Preparing…' : 'Prepare Testnet payment'}</button>}
      {prepared && !terminal && <button className="btn-primary !py-2" disabled={busy || walletConnecting || (!signedXdr && !reviewConfirmed)} onClick={() => runSubmission(signedXdr || prepared.unsignedXdr, Boolean(signedXdr))}>
        {busy ? phase === 'signing' ? 'Waiting for VARIAL…' : 'Submitting & checking…' : signedXdr ? 'Check status / retry submission' : 'Sign with VARIAL'}
      </button>}
      {prepared && terminal && <button className="btn-ghost !py-2" disabled={busy} onClick={resetAttempt}>Start a new payment</button>}
    </div>
    <div className="mt-3 flex items-center gap-2"><label className="text-xs font-semibold text-slate-500" htmlFor={`xlm-${request.id}`}>Testnet amount (XLM)</label><input id={`xlm-${request.id}`} className="input !w-28 !py-1.5" value={xlmAmount} disabled={busy || walletConnecting || Boolean(prepared)} onChange={(event) => { setXlmAmount(event.target.value); resetAttempt(); }} /></div>
    <p className="mt-2 text-[11px] leading-4 text-amber-700">A funded Testnet consumer account and a provider-configured Testnet public destination are required. Demo providers start without one. Never enter a secret key here.</p>

    {prepared && <section className="mt-4 rounded-lg border border-slate-200 bg-white p-3" aria-label="Review Stellar transaction before signing">
      <div className="flex items-center justify-between gap-2"><h3 className="text-xs font-bold text-forest-900">Review before signing</h3><span className="text-[10px] font-bold uppercase text-slate-500">{phaseLabel}</span></div>
      <dl className="mt-2 grid gap-2 text-[11px] leading-4 text-slate-600 sm:grid-cols-2">
        <div><dt className="font-bold text-slate-500">Plan / request</dt><dd>{prepared.payment.planName} · {request.id}</dd></div>
        <div><dt className="font-bold text-slate-500">Network / asset</dt><dd>Stellar Testnet · {prepared.asset}</dd></div>
        <div><dt className="font-bold text-slate-500">Amount</dt><dd className="font-mono">{prepared.amount} XLM</dd></div>
        <div><dt className="font-bold text-slate-500">Memo</dt><dd className="font-mono">{prepared.memo}</dd></div>
        <div className="sm:col-span-2"><dt className="font-bold text-slate-500">Consumer source</dt><dd className="break-all font-mono">{prepared.source}</dd></div>
        <div className="sm:col-span-2"><dt className="font-bold text-slate-500">Provider destination</dt><dd className="break-all font-mono">{prepared.destination}</dd></div>
        <div className="sm:col-span-2"><dt className="font-bold text-slate-500">Prepared transaction hash</dt><dd className="break-all font-mono">{prepared.txHash}</dd></div>
      </dl>
      {!signedXdr && !terminal && <label className="mt-3 flex items-start gap-2 text-xs leading-5 text-slate-700"><input type="checkbox" className="mt-1 accent-forest-700" checked={reviewConfirmed} onChange={(event) => setReviewConfirmed(event.target.checked)} /><span>I reviewed the source, destination, XLM asset, amount, memo, plan and Testnet network. I understand that VARIAL signing alone is not payment success.</span></label>}
      {signedXdr && <p className="mt-3 text-[11px] leading-4 text-amber-700">A signed envelope exists in this browser session. Retrying submits or reconciles that same hash; it does not create a new payment.</p>}
    </section>}

    {transactionHash && <section className="mt-4 rounded-lg border border-slate-200 bg-white p-3" aria-label="Stellar Testnet transaction details">
      <h3 className="text-xs font-bold text-forest-900">Transaction details</h3>
      <dl className="mt-2 grid gap-2 text-[11px] leading-4 text-slate-600">
        <div><dt className="font-bold text-slate-500">Status</dt><dd>{attemptStatus || phaseLabel}</dd></div>
        <div><dt className="font-bold text-slate-500">Transaction hash</dt><dd className="break-all font-mono">{transactionHash}</dd></div>
      </dl>
      {explorerUrl && <a href={explorerUrl} target="_blank" rel="noreferrer" className="mt-3 inline-block text-xs font-bold text-forest-700 underline">View transaction on Stellar Testnet Explorer ↗</a>}
      <p className="mt-2 text-[11px] leading-4 text-slate-500">The hash and Explorer link identify the Testnet transaction; they do not prove electricity delivery or naira settlement.</p>
    </section>}

    {message && <p className={`mt-3 rounded-lg p-3 text-xs leading-5 ${messageClass}`} role="status">{message}</p>}
    {error && <p className="mt-3 rounded-lg bg-red-50 p-3 text-xs leading-5 text-red-700" role="alert">{error}</p>}
  </div>;
}
