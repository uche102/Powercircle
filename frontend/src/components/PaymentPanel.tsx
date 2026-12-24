import { useEffect, useRef, useState } from 'react';
import { api, formatDateTime, formatNGN, json } from '../lib/api';
import { reconcilePendingStellarPayment, submitSignedStellarPayment, type StellarSubmissionResult } from '../lib/stellarPayment';
import { TESTNET_PASSPHRASE, signVarialTransaction } from '../lib/varialWallet';
import { useVarialWallet } from '../lib/varialWalletContext';
import type { ConnectionRequest, Payment, PaymentQuote, PaymentStatus, Provider } from '../lib/types';
import { WalletConnectButton } from './WalletConnectButton';
import { PaymentEligibilityBadge, TestnetDemoBadge } from './ui';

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
  networkFee?: string;
  networkFeeStroops?: string;
  quote?: PaymentQuote;
  quoteId?: string;
  ngnPerXlm?: string;
  amountXlm?: string;
  expiresAt?: string;
}

type PaymentPhase = 'idle' | 'review' | 'signing' | 'submitting' | 'pending' | 'verified' | 'failed';
type MessageKind = 'info' | 'success' | 'pending' | 'error';

const explorerUrlFor = (hash: string) => `https://stellar.expert/explorer/testnet/tx/${hash}`;
const errorMessage = (reason: unknown, fallback: string) => {
  if (reason instanceof Error) return reason.message;
  if (typeof reason === 'object' && reason && 'message' in reason && typeof reason.message === 'string') return reason.message;
  return fallback;
};

export function PaymentPanel({ request, provider, onRefresh }: { request?: ConnectionRequest; provider?: Provider; onRefresh: () => void }) {
  const { wallet, connecting: walletConnecting } = useVarialWallet();
  const direct = Boolean(provider);
  const testnetDemo = provider?.testnetDemo === true || request?.testnetDemo === true;
  const requestId = request?.id ?? '';
  const providerId = provider?.id ?? request?.providerId ?? '';
  const providerName = provider?.name ?? request?.providerName ?? '';
  const [busy, setBusy] = useState(false);
  const [phase, setPhase] = useState<PaymentPhase>('idle');
  const [message, setMessage] = useState('');
  const [messageKind, setMessageKind] = useState<MessageKind>('info');
  const [error, setError] = useState('');
  const [selectedPlanId, setSelectedPlanId] = useState(provider?.plans.find((plan) => Number.isSafeInteger(plan.priceNGN) && plan.priceNGN > 0)?.id ?? '');
  const [prepared, setPrepared] = useState<Prepared | null>(null);
  const [signedXdr, setSignedXdr] = useState<string | null>(null);
  const [reviewConfirmed, setReviewConfirmed] = useState(false);
  const [attemptStatus, setAttemptStatus] = useState<PaymentStatus | null>(null);
  const [transactionHash, setTransactionHash] = useState('');
  const [explorerUrl, setExplorerUrl] = useState('');
  const walletKey = wallet ? `${wallet.address}:${wallet.networkPassphrase}` : null;
  const previousWalletKey = useRef(walletKey);

  useEffect(() => {
    if (previousWalletKey.current === walletKey) return;
    previousWalletKey.current = walletKey;
    // A prepared source or signed envelope belongs to the previous wallet
    // session. Never carry either across disconnect, reconnect, or account
    // switching; the backend still remains authoritative for any submission.
    setPrepared(null); setSignedXdr(null); setReviewConfirmed(false); setAttemptStatus(null);
    setPhase('idle'); setTransactionHash(''); setExplorerUrl(''); setMessage(''); setError('');
  }, [walletKey]);

  useEffect(() => {
    if (!direct) return;
    const plans = provider?.plans ?? [];
    if (!plans.some((plan) => plan.id === selectedPlanId && Number.isSafeInteger(plan.priceNGN) && plan.priceNGN > 0)) {
      setSelectedPlanId(plans.find((plan) => Number.isSafeInteger(plan.priceNGN) && plan.priceNGN > 0)?.id ?? '');
    }
  }, [direct, provider, selectedPlanId]);

  if (!request && !provider) return <div className="mt-4 rounded-xl bg-slate-50 p-3 text-xs leading-5 text-slate-500">A request or provider is required to prepare a payment.</div>;
  if (request && !['Accepted', 'Active'].includes(request.status)) return <div className="mt-4 rounded-xl bg-slate-50 p-3 text-xs leading-5 text-slate-500">Payment becomes available after the provider accepts the request. Acceptance alone does not confirm a physical connection.</div>;
  const requestPaymentBlocked = Boolean(request && (request.providerAvailable === false
    || (request.providerVerification !== undefined && request.providerVerification !== 'Verified (platform)')
    || request.providerHasConfirmedPrice === false));
  if (requestPaymentBlocked) return <div className="mt-4 rounded-xl bg-amber-50 p-3 text-xs leading-5 text-amber-800"><strong>Payment unavailable.</strong> Contact the provider for pricing. Payment requires completed onboarding, platform verification, and a confirmed price.</div>;
  if (provider && (!provider.available || provider.paymentEligible === false)) return <div className="mt-4 rounded-xl bg-amber-50 p-3 text-xs leading-5 text-amber-800"><strong>{provider.testnetDemo ? 'Testnet demonstration unavailable.' : 'Testnet payment demonstration unavailable.'}</strong> {provider.paymentEligibilityReason || 'Requires an available provider listing and provider-listed plan price.'}</div>;
  if (direct && !provider?.plans.some((plan) => Number.isSafeInteger(plan.priceNGN) && plan.priceNGN > 0)) return <div className="mt-4 rounded-xl bg-amber-50 p-3 text-xs leading-5 text-amber-800"><strong>Contact provider for pricing.</strong> A demonstration payment cannot be prepared without a confirmed positive plan price.</div>;

  const resetAttempt = () => {
    setPrepared(null); setSignedXdr(null); setReviewConfirmed(false); setAttemptStatus(null);
    setPhase('idle'); setTransactionHash(''); setExplorerUrl(''); setMessage(''); setError('');
  };

  const demoPayment = async () => {
    setBusy(true); setError(''); setMessage('');
    try {
      const result = await api<{ payment: Payment }>('/payments/demo', json({ requestId: requestId }));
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
      setMessage('Connect Wallet before preparing a Testnet payment.');
      return;
    }
    const selectedPlan = direct ? provider?.plans.find((plan) => plan.id === selectedPlanId) : undefined;
    if (direct && (!selectedPlan || !Number.isSafeInteger(selectedPlan.priceNGN) || selectedPlan.priceNGN <= 0)) {
      setMessageKind('error');
      setMessage('Select a plan with a confirmed positive NGN price before requesting a quotation.');
      return;
    }

    setBusy(true); setError(''); setMessage(''); setExplorerUrl(''); setTransactionHash('');
    setSignedXdr(null); setReviewConfirmed(false); setAttemptStatus(null); setPhase('idle');
    try {
      let result: Prepared;
      let directQuote: PaymentQuote | undefined;
      if (direct) {
        const quoteResponse = await api<PaymentQuote & { quote?: PaymentQuote }>('/payments/stellar/quote', json({
          providerId, planId: selectedPlanId, source: wallet.address,
        }));
        directQuote = quoteResponse.quote ?? quoteResponse;
        if (directQuote.paymentType !== 'direct' || directQuote.requestId
          || directQuote.providerId !== providerId || directQuote.planId !== selectedPlanId
          || directQuote.source !== wallet.address || !directQuote.destination
          || directQuote.amountNGN !== selectedPlan?.priceNGN || !directQuote.amountXlm
          || !directQuote.expiresAt || !Number.isFinite(Date.parse(directQuote.expiresAt))
          || Date.parse(directQuote.expiresAt) <= Date.now()) {
          throw new Error('The backend quotation does not match the selected plan, wallet, provider, or expiry. No signature was requested.');
        }
        result = await api<Prepared>('/payments/stellar/prepare', json({
          providerId, planId: selectedPlanId, quoteId: directQuote.quoteId,
          source: wallet.address, paymentId: prepared?.paymentId,
        }));
      } else {
        result = await api<Prepared>('/payments/stellar/prepare', json({
          requestId, source: wallet.address, paymentId: prepared?.paymentId,
        }));
      }
      // The API remains authoritative, but the browser also refuses to review or
      // sign a response that is not explicitly for this Testnet wallet/source.
      if (result.network !== 'testnet' || result.networkPassphrase !== TESTNET_PASSPHRASE || result.source !== wallet.address
        || (direct && directQuote && result.destination !== directQuote.destination)) {
        throw new Error('The prepared transaction does not match this Stellar Testnet wallet or server-issued quote. No signature was requested.');
      }
      const returnedQuoteId = result.quoteId ?? result.quote?.quoteId ?? result.payment.stellarQuoteId;
      if (direct && !returnedQuoteId) throw new Error('The direct preparation did not return its required NGN quotation. No signature was requested.');
      if (returnedQuoteId) {
        const returnedQuoteExpiry = result.quote?.expiresAt ?? result.expiresAt ?? result.payment.stellarQuoteExpiresAt;
        const returnedAmount = result.quote?.amountXlm ?? result.amountXlm ?? result.payment.stellarQuotedXlm ?? result.amount;
        const quoteSource = result.quote?.source ?? result.source;
        const quoteDestination = result.quote?.destination ?? result.destination;
        const quoteRequestId = result.quote?.requestId ?? result.payment.requestId;
        const quotePlanId = result.quote?.planId ?? result.payment.planId;
        const expectedPlanId = direct ? selectedPlanId : request?.planId;
        const expectedRequestId = direct ? undefined : requestId;
        if (quoteSource !== wallet.address || quoteDestination !== result.destination
          || quoteRequestId !== expectedRequestId || quotePlanId !== expectedPlanId || returnedAmount !== result.amount
          || (direct && (result.quote?.paymentType === 'request' || result.payment.paymentType !== 'direct'))) {
          throw new Error('The prepared transaction does not match its NGN quotation. No signature was requested.');
        }
        if (!returnedQuoteExpiry || !Number.isFinite(Date.parse(returnedQuoteExpiry)) || Date.parse(returnedQuoteExpiry) <= Date.now()) {
          throw new Error('The quotation expired or has no valid expiry before preparation completed. Request a new quote.');
        }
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
    const reviewQuoteExpiry = prepared.quote?.expiresAt ?? prepared.expiresAt ?? prepared.payment.stellarQuoteExpiresAt;
    const hasQuote = Boolean(prepared.quoteId || prepared.quote || prepared.payment.stellarQuoteId);
    if (hasQuote && !alreadySigned && (!reviewQuoteExpiry || !Number.isFinite(Date.parse(reviewQuoteExpiry)) || Date.parse(reviewQuoteExpiry) <= Date.now())) {
      setPrepared(null); setSignedXdr(null); setReviewConfirmed(false); setPhase('idle'); setAttemptStatus(null);
      setTransactionHash(''); setExplorerUrl(''); setMessageKind('error');
      setMessage('This quotation has expired. Prepare a new quote before requesting a VARIAL signature.');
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

      setPhase('submitting'); setAttemptStatus(alreadySigned ? attemptStatus : 'Submitted'); setMessageKind('info');
      setMessage(alreadySigned
        ? 'Checking the backend-recorded transaction with Horizon. No new submission is being made.'
        : 'The signed envelope was created in VARIAL. It is being submitted to Stellar Testnet and checked with Horizon; signing alone is not payment success.');
      const quoteId = prepared.quoteId ?? prepared.quote?.quoteId ?? prepared.payment.stellarQuoteId;
      const result: StellarSubmissionResult = alreadySigned
        ? await reconcilePendingStellarPayment(await api<StellarSubmissionResult>(`/payments/${prepared.paymentId}/stellar/reconcile`, { method: 'POST' }))
        : await submitSignedStellarPayment(prepared.paymentId, signedEnvelope, quoteId);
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
      const status = typeof reason === 'object' && reason && 'status' in reason && typeof reason.status === 'number' ? reason.status : undefined;
      if (status === 410) {
        // An expired quote can never be retried successfully. Discard the
        // browser's signed draft and require a fresh backend quotation.
        setPrepared(null); setSignedXdr(null); setReviewConfirmed(false); setPhase('idle'); setAttemptStatus(null);
        setTransactionHash(''); setExplorerUrl(''); setMessageKind('error');
        setMessage('The quotation expired before submission. No new transaction was submitted; prepare a new quote.');
      } else if (signedEnvelope) {
        setPhase('pending'); setMessageKind('pending');
        setAttemptStatus((current) => current === 'Pending' ? 'Verification pending' : current);
        setTransactionHash((current) => current || prepared.txHash);
        setExplorerUrl((current) => current || explorerUrlFor(prepared.txHash));
        setMessage('The outcome is uncertain. Check Horizon status to refresh the backend-recorded transaction. Do not sign or send another transfer while it remains unresolved.');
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
  const quote = prepared?.quote;
  const quoteId = prepared?.quoteId ?? quote?.quoteId ?? prepared?.payment.stellarQuoteId;
  const quotedXlm = quote?.amountXlm ?? prepared?.amountXlm ?? prepared?.amount;
  const quoteRate = quote?.ngnPerXlm ?? prepared?.ngnPerXlm ?? prepared?.payment.stellarNgNPerXlm;
  const quoteExpiry = quote?.expiresAt ?? prepared?.expiresAt ?? prepared?.payment.stellarQuoteExpiresAt;
  const networkFee = prepared?.networkFee ?? prepared?.payment.stellarNetworkFee;

  return <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
    <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-xs font-bold uppercase tracking-wide text-slate-500">{testnetDemo ? 'PowerCircle Testnet Demo Provider' : direct ? 'Direct Testnet payment' : 'Payment demonstration'}</p><span className="text-[10px] font-semibold text-slate-400">Stellar Testnet · simulated value · no NGN settlement</span></div>
    <div className="mt-2 flex flex-wrap gap-2">{testnetDemo && <TestnetDemoBadge />}{provider && <PaymentEligibilityBadge eligible={provider.paymentEligible} testnetDemo={provider.paymentEligible === true} />}</div>
    <p className="mt-2 text-xs leading-5 text-slate-500">{testnetDemo ? 'Platform-owned Testnet demonstration plan only. The illustrative NGN price is a quotation reference; no real company partnership, electricity delivery, or naira settlement is created.' : direct ? `Testnet demonstration associated with ${providerName}; the XLM goes to the provider-configured Testnet wallet when available, or the shared demo recipient otherwise. Review the full address before signing; no naira settlement is created.` : 'Record a labelled demo entry or complete a Testnet XLM demonstration payment with VARIAL. Testnet XLM is a simulated value; the naira plan price is a reference, not an automatic conversion or settlement.'}</p>
    {provider?.demo && !testnetDemo && <p className="mt-2 rounded-lg bg-amber-50 p-2 text-[11px] leading-4 text-amber-800">Demo Provider verification is fictional platform demonstration only; not regulatory licensing or independent verification.</p>}
    {provider?.paymentEligibilityReason && <p className="mt-2 text-[11px] leading-4 text-slate-500">{provider.paymentEligibilityReason}</p>}
    {direct && provider && provider.verification !== 'Verified (platform)' && <p className="mt-2 rounded-lg border border-amber-300 bg-amber-50 p-2 text-[11px] leading-4 text-amber-900"><strong>Unverified listing — Testnet demo only.</strong> A payment does not verify this provider. Confirm the configured recipient is the intended wallet before signing.</p>}
    {direct && provider && !prepared && <dl className="mt-3 grid gap-2 rounded-lg border border-slate-200 bg-white p-3 text-[11px] leading-4 text-slate-600 sm:grid-cols-2">
      <div><dt className="font-bold text-slate-500">Provider</dt><dd>{provider.name} · {provider.category}</dd></div>
      <div><dt className="font-bold text-slate-500">Verification</dt><dd>{provider.verification}</dd></div>
      <div className="sm:col-span-2"><dt className="font-bold text-slate-500">Service locations</dt><dd>{provider.testnetDemo ? 'No physical service area — Testnet demonstration only' : provider.serviceAreas.map((area) => `${area.state}: ${area.cities.join(', ')}`).join(' · ')}</dd></div>
      <div className="sm:col-span-2"><dt className="font-bold text-slate-500">Configured Testnet recipient</dt><dd className="break-all font-mono">Provider-configured wallet when available; otherwise shared demo recipient. The full address appears in the payment review before signing.</dd></div>
    </dl>}
    <section className="mt-4" aria-label="VARIAL wallet connection"><WalletConnectButton showAddress /></section>
    {!wallet && <p className="mt-2 text-[11px] leading-4 text-amber-700">Connect Wallet to enable preparation. The wallet must use Stellar Testnet.</p>}

    <div className="mt-3 flex flex-col gap-2 sm:flex-row">
      {!direct && !testnetDemo && <button className="btn-ghost !py-2" disabled={busy || walletConnecting || Boolean(prepared)} onClick={demoPayment}>Record demo payment</button>}
      {!prepared && <button className="btn-primary !py-2" disabled={busy || walletConnecting || !wallet} onClick={preparePayment}>{busy ? 'Preparing…' : direct ? 'Get NGN quote & prepare Testnet payment' : 'Prepare Testnet payment'}</button>}
      {prepared && !terminal && !signedXdr && <button className="btn-ghost !py-2" disabled={busy} onClick={resetAttempt}>Start over</button>}
      {prepared && !terminal && <button className="btn-primary !py-2" disabled={busy || walletConnecting || (!signedXdr && !reviewConfirmed)} onClick={() => runSubmission(signedXdr || prepared.unsignedXdr, Boolean(signedXdr))}>
        {busy ? phase === 'signing' ? 'Waiting for VARIAL…' : 'Checking Horizon…' : signedXdr ? 'Check Horizon status' : 'Sign with VARIAL'}
      </button>}
      {prepared && terminal && <button className="btn-ghost !py-2" disabled={busy} onClick={resetAttempt}>Start a new payment</button>}
    </div>
    {direct ? <div className="mt-3 rounded-lg border border-slate-200 bg-white p-3">
      <label className="text-xs font-semibold text-slate-500" htmlFor={`plan-${providerId}`}>Plan and NGN reference price</label>
      <select id={`plan-${providerId}`} className="input mt-1" value={selectedPlanId} disabled={busy || walletConnecting || Boolean(prepared)} onChange={(event) => { setSelectedPlanId(event.target.value); resetAttempt(); }}>
        <option value="">Choose a plan</option>
        {provider?.plans.filter((plan) => Number.isSafeInteger(plan.priceNGN) && plan.priceNGN > 0).map((plan) => <option key={plan.id} value={plan.id}>{plan.name} · {formatNGN(plan.priceNGN)}</option>)}
      </select>
      {selectedPlanId && <p className="mt-2 text-[11px] leading-4 text-slate-600">Selected NGN reference: <strong>{formatNGN(provider?.plans.find((plan) => plan.id === selectedPlanId)?.priceNGN)}</strong>. Preparing requests a backend NGN→XLM quote with expiry and network fee; you never enter an XLM amount.</p>}
    </div>
      : <p className="mt-3 rounded-lg bg-white p-3 text-[11px] leading-4 text-slate-600">For an NGN-denominated plan, Prepare Testnet payment first creates a backend quotation. The XLM amount is calculated from the plan’s NGN price; it is not entered or accepted from the browser.</p>}
    <p className="mt-2 text-[11px] leading-4 text-amber-700">A funded consumer Testnet account is required. The backend uses the provider-configured Testnet wallet when available, otherwise the shared demo recipient; confirm the exact full address before signing. Never enter a secret key here.</p>

    {prepared && <section className="mt-4 rounded-lg border border-slate-200 bg-white p-3" aria-label="Review Stellar transaction before signing">
      <div className="flex items-center justify-between gap-2"><h3 className="text-xs font-bold text-forest-900">Review before signing</h3><span className="text-[10px] font-bold uppercase text-slate-500">{phaseLabel}</span></div>
      {(quote || prepared.payment.stellarQuoteId) && <section className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3" aria-label="NGN to XLM quotation">
        <h4 className="text-xs font-bold text-amber-900">NGN plan quotation · demonstration only</h4>
        <dl className="mt-2 grid gap-2 text-[11px] leading-4 text-amber-900 sm:grid-cols-2">
          <div><dt className="font-bold">NGN plan price</dt><dd>{formatNGN(prepared.payment.amountNGN ?? quote?.amountNGN)}</dd></div>
          <div><dt className="font-bold">Equivalent XLM</dt><dd className="font-mono">{quotedXlm ?? '—'} XLM</dd></div>
          <div><dt className="font-bold">Demonstration rate</dt><dd>{quoteRate ? `₦${quoteRate} NGN per XLM` : 'Backend demonstration rate'}</dd></div>
          <div><dt className="font-bold">Estimated Stellar network fee</dt><dd className="font-mono">{networkFee ? `${networkFee} XLM` : '—'}</dd></div>
          {quoteId && <div className="sm:col-span-2"><dt className="font-bold">Quote ID</dt><dd className="break-all font-mono">{quoteId}</dd></div>}
          {quoteExpiry && <div className="sm:col-span-2"><dt className="font-bold">Quote expires</dt><dd>{formatDateTime(quoteExpiry)}</dd></div>}
        </dl>
        <p className="mt-2 text-[10px] leading-4 text-amber-800">The rate is demonstration-only, not a real exchange or redemption guarantee. Testnet XLM has no real naira value, and a provider does not receive naira through this transaction.</p>
      </section>}
      <dl className="mt-2 grid gap-2 text-[11px] leading-4 text-slate-600 sm:grid-cols-2">
        <div><dt className="font-bold text-slate-500">{direct ? 'Direct provider payment' : 'Plan / request'}</dt><dd>{direct ? providerName : `${prepared.payment.planName ?? 'Plan'} · ${requestId}`}</dd></div>
        {direct && provider && <>
          <div><dt className="font-bold text-slate-500">Provider</dt><dd>{provider.name} · {provider.category}</dd></div>
          <div><dt className="font-bold text-slate-500">Verification</dt><dd>{provider.verification}</dd></div>
          <div className="sm:col-span-2"><dt className="font-bold text-slate-500">Service locations</dt><dd>{provider.testnetDemo ? 'No physical service area — Testnet demonstration only' : provider.serviceAreas.map((area) => `${area.state}: ${area.cities.join(', ')}`).join(' · ')}</dd></div>
        </>}
        <div><dt className="font-bold text-slate-500">Network / asset</dt><dd>Stellar Testnet · {prepared.asset}</dd></div>
        <div><dt className="font-bold text-slate-500">Amount</dt><dd className="font-mono">{prepared.amount} XLM</dd></div>
        {direct && <div><dt className="font-bold text-slate-500">Estimated Stellar network fee</dt><dd className="font-mono">{networkFee ? `${networkFee} XLM` : '—'}</dd></div>}
        <div><dt className="font-bold text-slate-500">Memo</dt><dd className="font-mono">{prepared.memo}</dd></div>
        <div className="sm:col-span-2"><dt className="font-bold text-slate-500">Consumer source · connected VARIAL wallet</dt><dd className="break-all font-mono">{prepared.source}</dd></div>
        <div className="sm:col-span-2"><dt className="font-bold text-slate-500">Actual Testnet recipient</dt><dd className="break-all font-mono">{prepared.destination}</dd></div>
        <div className="sm:col-span-2"><dt className="font-bold text-slate-500">Prepared transaction hash</dt><dd className="break-all font-mono">{prepared.txHash}</dd></div>
      </dl>
      {!signedXdr && !terminal && <label className="mt-3 flex items-start gap-2 text-xs leading-5 text-slate-700"><input type="checkbox" className="mt-1 accent-forest-700" checked={reviewConfirmed} onChange={(event) => setReviewConfirmed(event.target.checked)} /><span>I reviewed the source, configured recipient, XLM asset, amount, memo, {direct ? 'provider and locations' : 'plan and request'} and Testnet network. I understand that VARIAL signing alone is not payment success.</span></label>}
      {signedXdr && <p className="mt-3 text-[11px] leading-4 text-amber-700">A signed envelope exists in this browser session. “Check Horizon status” only reconciles the backend-recorded hash; it does not submit another transaction.</p>}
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
