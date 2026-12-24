import { useCallback, useEffect, useRef, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { DashboardShell } from '../components/DashboardShell';
import { PaymentPanel } from '../components/PaymentPanel';
import { ProviderWalletTransferPanel } from '../components/ProviderWalletTransferPanel';
import { EmptyState, ErrorState, Loading, PageHeader, StatCard, StatusBadge, TestnetDemoBadge } from '../components/ui';
import { useAuth } from '../lib/auth';
import { api, formatDate, formatDateTime, formatNGN, formatNGNAmount, json } from '../lib/api';
import type { Payment, PaymentStatus, Provider, SorobanInvocationView } from '../lib/types';

interface ReconcileResult {
  payment: Payment;
  message?: string;
  verification?: { dualVerified: boolean; manualReview: boolean };
}
interface SorobanResult { payment: Payment; message?: string; }
interface HistoryResult { invocations: SorobanInvocationView[]; }

const stellarExplorer = (hash: string) => `https://stellar.expert/explorer/testnet/tx/${hash}`;
const isDirectPayment = (payment: Payment) => payment.paymentType === 'direct' || !payment.requestId;
const providerLocations = (payment: Payment) => payment.providerServiceAreas?.map((area) => `${area.state}: ${area.cities.join(', ')}`).join(' · ') || 'Location not recorded';

export default function PaymentsPage({ role }: { role: 'consumer' | 'provider' }) {
  const { user } = useAuth();
  const [payments, setPayments] = useState<Payment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [checking, setChecking] = useState<string | null>(null);
  const [sorobanConfigured, setSorobanConfigured] = useState(false);
  const [histories, setHistories] = useState<Record<string, SorobanInvocationView[]>>({});
  const [historyOpen, setHistoryOpen] = useState<string | null>(null);
  const [historyLoading, setHistoryLoading] = useState<string | null>(null);
  const [copiedReferenceId, setCopiedReferenceId] = useState('');
  const [providers, setProviders] = useState<Provider[]>([]);
  const [directProviderId, setDirectProviderId] = useState('');
  const [providersLoading, setProvidersLoading] = useState(false);
  const [providersError, setProvidersError] = useState('');
  const paymentsRef = useRef<Payment[]>(payments);
  const autoReconcileInFlight = useRef(new Set<string>());
  paymentsRef.current = payments;

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const result = await api<{ payments: Payment[] }>('/payments');
      setPayments(result.payments);
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Payments could not be loaded.'); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { if (user?.role === role) load(); }, [user, role, load]);
  useEffect(() => {
    if (role !== 'consumer' || user?.role !== 'consumer') return;
    let active = true;
    const reconcilePendingPayments = async () => {
      if (!active || document.visibilityState === 'hidden') return;
      const pending = paymentsRef.current.filter((payment) =>
        !payment.demo && Boolean(payment.stellarTxHash)
        && ['Pending', 'Submitted', 'Verification pending'].includes(payment.status),
      );
      await Promise.all(pending.map(async (payment) => {
        if (autoReconcileInFlight.current.has(payment.id)) return;
        autoReconcileInFlight.current.add(payment.id);
        try {
          const result = await api<ReconcileResult>(`/payments/${payment.id}/stellar/reconcile`, { method: 'POST' });
          if (!active) return;
          setPayments((current) => current.map((item) => {
            if (item.id !== result.payment.id) return item;
            const updated = result.payment;
            return item.status === updated.status && item.ledger === updated.ledger
              && item.stellarTxHash === updated.stellarTxHash ? item : updated;
          }));
          if (result.payment.status !== payment.status && ['Verified', 'Failed'].includes(result.payment.status)) {
            setNotice(result.payment.status === 'Verified'
              ? 'Horizon confirmed this Testnet payment.'
              : 'Horizon confirmed this Testnet payment failed.');
          }
        } catch {
          // Keep the current status; transient Horizon/RPC errors are retried on the next pass.
        } finally {
          autoReconcileInFlight.current.delete(payment.id);
        }
      }));
    };
    const onVisible = () => { if (document.visibilityState === 'visible') void reconcilePendingPayments(); };
    const interval = window.setInterval(() => { void reconcilePendingPayments(); }, 5_000);
    const initialCheck = window.setTimeout(() => { void reconcilePendingPayments(); }, 1_000);
    window.addEventListener('focus', onVisible);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      active = false;
      window.clearInterval(interval);
      window.clearTimeout(initialCheck);
      window.removeEventListener('focus', onVisible);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [role, user?.role]);
  useEffect(() => {
    api<{ soroban?: { configured: boolean; writeConfigured: boolean } }>('/health')
      .then((result) => setSorobanConfigured(Boolean(result.soroban?.writeConfigured)))
      .catch(() => setSorobanConfigured(false));
  }, []);
  useEffect(() => {
    if (user?.role !== 'consumer') return;
    let active = true;
    setProvidersLoading(true); setProvidersError('');
    api<{ providers: Provider[] }>('/providers')
      .then((result) => { if (active) setProviders(result.providers); })
      .catch((reason) => { if (active) setProvidersError(reason instanceof Error ? reason.message : 'Providers could not be loaded.'); })
      .finally(() => { if (active) setProvidersLoading(false); });
    return () => { active = false; };
  }, [user?.role]);

  const copyPaymentReference = async (paymentId: string) => {
    try {
      await navigator.clipboard.writeText(paymentId);
      setCopiedReferenceId(paymentId);
      window.setTimeout(() => setCopiedReferenceId((current) => current === paymentId ? '' : current), 2000);
    } catch {
      setNotice(`Payment reference ID: ${paymentId}. Select and copy the ID shown in the record.`);
    }
  };
  const updatePayment = (updated: Payment) => setPayments((current) => current.map((item) => item.id === updated.id ? updated : item));
  const reconcile = async (payment: Payment, combined = false) => {
    if (!payment.stellarTxHash) return;
    setChecking(payment.id); setError(''); setNotice('');
    try {
      const result = await api<ReconcileResult>(`/payments/${payment.id}/${combined ? 'soroban' : 'stellar'}/reconcile`, { method: 'POST' });
      updatePayment(result.payment);
      setNotice(result.message || (combined && result.verification?.manualReview ? 'Manual review is required. Chain evidence was not merged into one verification.' : `Transaction ${result.payment.status}.`));
    } catch (reason) { setError(reason instanceof Error ? reason.message : `${combined ? 'Horizon and Soroban' : 'Horizon'} reconciliation failed.`); }
    finally { setChecking(null); }
  };
  const recordSoroban = async (payment: Payment) => {
    setChecking(payment.id); setError(''); setNotice('');
    try {
      const result = await api<SorobanResult>(`/payments/${payment.id}/soroban/record`, json({ status: 'Submitted' }));
      updatePayment(result.payment);
      setNotice(result.message || 'The Soroban reference was submitted. Horizon verification remains separate.');
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Soroban reference submission failed.'); }
    finally { setChecking(null); }
  };
  const toggleHistory = async (payment: Payment) => {
    if (historyOpen === payment.id) { setHistoryOpen(null); return; }
    setHistoryOpen(payment.id);
    if (histories[payment.id]) return;
    setHistoryLoading(payment.id); setError('');
    try {
      const result = await api<HistoryResult>(`/payments/${payment.id}/soroban/invocations`);
      setHistories((current) => ({ ...current, [payment.id]: result.invocations }));
    } catch (reason) { setHistoryOpen(null); setError(reason instanceof Error ? reason.message : 'Soroban invocation history could not be loaded.'); }
    finally { setHistoryLoading(null); }
  };

  if (!user) return <Navigate to="/signin" replace />;
  if (user.role !== role) return <Navigate to={user.role === 'admin' ? '/signin' : user.role === 'provider' ? '/provider' : '/dashboard'} replace />;
  const directProvider = providers.find((provider) => provider.id === directProviderId);
  const unresolved = (status: PaymentStatus) => ['Pending', 'Submitted', 'Verification pending', 'Failed'].includes(status);
  const dualVerified = payments.filter((payment) => payment.status === 'Verified' && payment.soroban?.status === 'Verified').length;
  return <DashboardShell>
    <PageHeader eyebrow={role === 'consumer' ? 'Payments & transaction history' : 'Provider transactions'} title={role === 'consumer' ? 'Payment records' : 'Customer transactions'} description="Demo records, Horizon transactions, and Soroban contract references are deliberately separated. A verified transaction is not proof of electricity delivery or naira settlement." />
    {role === 'consumer' && <section className="card mb-6 p-5" aria-label="Direct Testnet payment">
      <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-lg font-bold text-forest-900">Direct Testnet payment</h2><p className="mt-1 text-xs leading-5 text-slate-500">Connect a funded VARIAL Testnet wallet and choose an XLM amount for a transfer associated with the selected listing. The backend routes to the selected provider's configured Testnet wallet when available, or the shared demo recipient otherwise; review the complete address before signing.</p></div><span className="badge bg-emerald-100 text-emerald-800">Stellar Testnet only · no NGN settlement</span></div>
      <div className="mt-3 rounded-lg bg-violet-50 p-3 text-xs leading-5 text-violet-900">Testnet XLM is not naira. Horizon confirms the transaction—not electricity delivery or a provider partnership.</div>
      <div className="mt-4 max-w-xl"><label className="label" htmlFor="direct-payment-provider">Provider</label><select id="direct-payment-provider" className="input" value={directProviderId} disabled={providersLoading} onChange={(event) => setDirectProviderId(event.target.value)}><option value="">Choose a provider</option>{providers.map((provider) => <option key={provider.id} value={provider.id}>{provider.name} · {provider.category}{provider.testnetDemo ? ' · PowerCircle Testnet Demo Provider · Testnet only' : provider.demo ? ' · Demo Provider' : ' · provider listing'}</option>)}</select></div>
      {providersLoading && <p className="mt-3 text-xs text-slate-500">Loading providers…</p>}{providersError && <p className="mt-3 rounded-lg bg-red-50 p-3 text-xs text-red-700" role="alert">{providersError}</p>}
      {directProvider ? <><ProviderWalletTransferPanel key={`wallet-${directProvider.id}`} provider={directProvider} onRefresh={load} />{directProvider.available && directProvider.paymentEligible && directProvider.plans.some((plan) => Number.isSafeInteger(plan.priceNGN) && plan.priceNGN > 0) && <PaymentPanel key={`plan-${directProvider.id}`} provider={directProvider} onRefresh={load} />}</> : !providersLoading && !providersError && <p className="mt-3 text-xs leading-5 text-slate-500">Select a provider to prepare a Testnet XLM transfer. The transaction review shows the exact recipient before you sign.</p>}
    </section>}
    {notice && <p className="mb-4 rounded-xl bg-amber-50 p-3 text-xs leading-5 text-amber-800" role="status">{notice}</p>}
    {loading ? <Loading label="Loading payment records…" /> : error && !payments.length ? <ErrorState message={error} retry={load} /> : <>
      {error && <p className="mb-4 rounded-xl bg-red-50 p-3 text-xs text-red-700" role="alert">{error}</p>}
      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <StatCard label="Verified on Horizon" value={payments.filter((payment) => payment.status === 'Verified').length} detail={`${dualVerified} also have verified Soroban records`} />
        <StatCard label="Demo records" value={payments.filter((payment) => payment.demo).length} detail="No blockchain payment" />
        <StatCard label="Pending / uncertain / failed" value={payments.filter((payment) => unresolved(payment.status)).length} detail="Not proof of delivery" />
      </div>
      {payments.length ? <>
        <section className="space-y-4 xl:hidden" aria-label="Payment records">
          {payments.map((payment) => {
            const canCheck = role === 'consumer' && Boolean(payment.stellarTxHash) && payment.status !== 'Refunded';
            const canRecordSoroban = role === 'consumer' && sorobanConfigured && !payment.demo && !isDirectPayment(payment) && Boolean(payment.stellarTxHash) && !payment.soroban;
            const canCheckBoth = canCheck && !isDirectPayment(payment) && Boolean(payment.soroban);
            const history = histories[payment.id];
            return <article key={payment.id} className="card min-w-0 overflow-hidden p-4 sm:p-5">
              <div className="flex min-w-0 flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1"><p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">{isDirectPayment(payment) ? 'Provider' : 'Request plan'}</p><h2 className="mt-1 break-words text-base font-bold text-forest-900">{isDirectPayment(payment) ? payment.providerName || 'Direct provider' : payment.planName || 'Service request'}</h2>{payment.providerTestnetDemo && <div className="mt-2"><TestnetDemoBadge /></div>}</div>
                <StatusBadge status={payment.status} />
              </div>
              <div className="mt-4 grid grid-cols-2 gap-3 rounded-xl bg-slate-50 p-3 text-xs">
                <div className="min-w-0"><p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Amount</p><p className="mt-1 break-words font-bold text-slate-800">{payment.demo ? formatNGN(payment.amountNGN) : `${payment.stellarActualXlm ?? payment.amountAsset} XLM`}</p>{payment.amountNGN != null && !payment.demo && <p className="mt-1 text-[10px] text-slate-500">Plan reference {formatNGN(payment.amountNGN)}</p>}{payment.stellarNgnEstimate && <p className="mt-1 text-[10px] leading-4 text-slate-500">Estimate {formatNGNAmount(payment.stellarNgnEstimate)} · demo rate</p>}</div>
                <div className="min-w-0"><p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Date</p><p className="mt-1 text-slate-700">{formatDate(payment.createdAt)}</p><p className="mt-1 break-words text-[10px] text-slate-500">{payment.demo ? 'Demo record' : 'Stellar Testnet'}</p></div>
              </div>
              <div className="mt-4 min-w-0">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Payment reference ID</p>
                <div className="mt-1 flex min-w-0 items-start gap-2"><code className="min-w-0 flex-1 break-all font-mono text-xs font-bold text-forest-800">{payment.id}</code><button type="button" className="shrink-0 text-xs font-bold text-forest-700 underline" aria-label={`Copy payment reference ID ${payment.id}`} onClick={() => void copyPaymentReference(payment.id)}>{copiedReferenceId === payment.id ? 'Copied' : 'Copy'}</button></div>
              </div>
              {payment.stellarTxHash && <a className="mt-3 block break-all rounded-lg border border-emerald-100 bg-emerald-50 p-3 font-mono text-[11px] leading-4 text-forest-700" href={stellarExplorer(payment.stellarTxHash)} target="_blank" rel="noreferrer">Horizon transaction · {payment.stellarTxHash} ↗</a>}
              {isDirectPayment(payment) && <div className="mt-3 space-y-1 text-[11px] leading-4 text-slate-500"><p>{payment.providerCategory || 'Provider category not recorded'} · {payment.providerVerification || 'Verification not recorded'}</p><p>{providerLocations(payment)}</p></div>}
              {payment.soroban && <div className="mt-3 rounded-lg border border-slate-200 p-3"><div className="flex flex-wrap items-center justify-between gap-2"><span className="text-xs font-semibold text-slate-700">Soroban reference</span><StatusBadge status={payment.soroban.status} /></div><p className="mt-2 break-all font-mono text-[10px] text-slate-500">{payment.soroban.reference}</p>{payment.soroban.invocationHash && <a className="mt-2 block break-all text-[10px] text-forest-700 underline" href={stellarExplorer(payment.soroban.invocationHash)} target="_blank" rel="noreferrer">Soroban invocation {payment.soroban.invocationHash} ↗</a>}{!isDirectPayment(payment) && <button type="button" className="mt-3 text-xs font-bold text-forest-700 underline" aria-expanded={historyOpen === payment.id} onClick={() => void toggleHistory(payment)}>{historyOpen === payment.id ? 'Hide invocation history' : 'View invocation history'}</button>}{historyOpen === payment.id && <div className="mt-2 break-words rounded-lg bg-slate-50 p-2 text-[10px] leading-4 text-slate-600">{historyLoading === payment.id ? 'Loading…' : history?.length ? history.map((invocation) => <div key={invocation.id} className="mb-2 border-b border-slate-200 pb-2 last:border-0"><p className="font-bold">{invocation.status}{invocation.requestedStatus ? ` · requested ${invocation.requestedStatus}` : ''}</p><p className="break-all font-mono">{invocation.invocationHash}</p><p>{formatDate(invocation.createdAt)}{invocation.ledger ? ` · ledger ${invocation.ledger}` : ''}</p>{invocation.error && <p className="text-red-600">{invocation.error}</p>}</div>) : <p>No Soroban invocations recorded.</p>}</div>}</div>}
              <div className="mt-4 flex flex-wrap gap-2">
                {canCheck && (canCheckBoth ? <button className="btn-ghost min-w-0 flex-1 !px-3 !text-xs" disabled={checking === payment.id} onClick={() => reconcile(payment, true)}>{checking === payment.id ? 'Checking…' : 'Check Horizon + Soroban'}</button> : <button className="btn-ghost min-w-0 flex-1 !px-3 !text-xs" disabled={checking === payment.id} onClick={() => reconcile(payment)}>{checking === payment.id ? 'Checking…' : 'Check Horizon'}</button>)}
                {canRecordSoroban && <button className="btn-ghost min-w-0 flex-1 !px-3 !text-xs" disabled={checking === payment.id} onClick={() => void recordSoroban(payment)}>{checking === payment.id ? 'Submitting…' : 'Record Soroban reference'}</button>}
              </div>
              {payment.status === 'Verification pending' && <p className="mt-3 text-[11px] leading-4 text-amber-800">Outcome is pending confirmation, not a failed payment.</p>}
            </article>;
          })}
        </section>
        <div className="card hidden overflow-x-auto xl:block"><table className="w-full min-w-[1000px] text-left text-sm"><thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-400"><tr><th className="px-5 py-4">Payment reference ID</th><th className="px-5 py-4">Provider / request</th><th className="px-5 py-4">Amount</th><th className="px-5 py-4">Network / asset</th><th className="px-5 py-4">Payment status</th><th className="px-5 py-4">Soroban reference / history</th><th className="px-5 py-4">Date</th>{role === 'consumer' && <th className="px-5 py-4">Chain checks</th>}</tr></thead><tbody className="divide-y divide-slate-100">{payments.map((payment) => {
        const canCheck = role === 'consumer' && Boolean(payment.stellarTxHash) && payment.status !== 'Refunded';
        const canRecordSoroban = role === 'consumer' && sorobanConfigured && !payment.demo && !isDirectPayment(payment) && Boolean(payment.stellarTxHash) && !payment.soroban;
        const canCheckBoth = canCheck && !isDirectPayment(payment) && Boolean(payment.soroban);
        const history = histories[payment.id];
        return <tr key={payment.id} className="align-top">
          <td className="px-5 py-4"><div className="flex min-w-40 items-start gap-2"><div className="min-w-0"><p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Payment reference ID</p><code className="mt-1 block break-all font-mono text-xs font-bold text-forest-800" title={payment.id}>{payment.id}</code></div><button type="button" className="shrink-0 text-[10px] font-bold text-forest-700 underline" aria-label={`Copy payment reference ID ${payment.id}`} onClick={() => void copyPaymentReference(payment.id)}>{copiedReferenceId === payment.id ? 'Copied' : 'Copy'}</button></div>{payment.stellarTxHash && <a className="mt-2 block max-w-44 break-all font-mono text-[10px] leading-4 text-forest-600 hover:underline" href={stellarExplorer(payment.stellarTxHash)} target="_blank" rel="noreferrer" title={payment.stellarTxHash}>Horizon transaction ↗<span className="mt-0.5 block select-all">{payment.stellarTxHash}</span></a>}</td>
          <td className="px-5 py-4"><p className="text-xs font-semibold text-slate-700">{isDirectPayment(payment) ? payment.providerName || 'Direct provider' : payment.planName}</p>{payment.providerTestnetDemo && <div className="mt-1"><TestnetDemoBadge /></div>}<p className="mt-1 font-mono text-[10px] text-slate-400">{isDirectPayment(payment) ? `Direct payment · ${payment.providerId}` : `${payment.planName ?? 'Plan'} · ${payment.requestId}`}</p>{isDirectPayment(payment) && <div className="mt-2 max-w-52 text-[10px] leading-4 text-slate-500"><p>{payment.providerCategory || 'Provider category not recorded'}</p><p>{payment.providerVerification || 'Verification not recorded'}</p><p>{providerLocations(payment)}</p>{payment.stellarDestination && <p className="mt-1 break-all font-mono">To {payment.stellarDestination}</p>}</div>}</td>
          <td className="px-5 py-4"><p className="font-bold text-slate-800">{payment.demo ? formatNGN(payment.amountNGN) : `${payment.stellarActualXlm ?? payment.amountAsset} XLM`}</p>
            {payment.demo ? <p className="mt-1 text-xs text-slate-400">{formatNGN(payment.amountNGN)} · demo only</p>
              : <div className="mt-1 space-y-1 text-[10px] leading-4 text-slate-500">
                  {payment.amountNGN != null && <p>{isDirectPayment(payment) ? 'Selected plan NGN reference' : 'Original NGN plan reference'}: {formatNGN(payment.amountNGN)}</p>}
                  {payment.amountNGN == null && payment.stellarNgnEstimate && <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-2 text-emerald-950">
                    <p className="font-bold">Indicative NGN estimate: {formatNGNAmount(payment.stellarNgnEstimate)}</p>
                    <p className="mt-0.5">At ₦{payment.stellarNgnEstimateRate} per XLM ({payment.stellarNgnEstimateRateBasis}). Demo estimate only—not live FX or naira settlement.</p>
                  </div>}
                  {payment.amountNGN == null && !payment.stellarNgnEstimate && <p>No NGN estimate is available for this transfer.</p>}
                  {payment.amountNGN != null && payment.stellarNgNPerXlm && <p>Demonstration rate: ₦{payment.stellarNgNPerXlm} NGN per XLM</p>}
                  {payment.stellarQuotedXlm && <p>Quoted XLM: <span className="font-mono">{payment.stellarQuotedXlm}</span></p>}
                  {payment.stellarActualXlm && <p>Actual submitted XLM: <span className="font-mono">{payment.stellarActualXlm}</span></p>}
                  <p>Network fee: <span className="font-mono">{payment.stellarNetworkFee ?? '—'} XLM</span></p>
                  {payment.stellarQuoteId && <p className="break-all font-mono">Quote: {payment.stellarQuoteId}</p>}
                  {payment.stellarQuoteExpiresAt && <p>Quote expiry: {formatDateTime(payment.stellarQuoteExpiresAt)}</p>}
                  <p>Simulated Testnet value; not naira settlement.</p>
                </div>}
          </td>
          <td className="px-5 py-4 text-xs text-slate-600">{payment.demo ? 'Demo only' : 'Stellar Testnet · simulated value'}<br />{payment.asset}{payment.stellarSource && <span className="mt-1 block max-w-44 break-all font-mono text-[10px] text-slate-400">From {payment.stellarSource}</span>}</td>
          <td className="px-5 py-4"><StatusBadge status={payment.status} /><p className="mt-1 text-[10px] text-slate-500">{payment.demo ? 'Demo — no chain verification' : payment.status === 'Verified' ? 'Horizon verified' : payment.status === 'Failed' ? 'Failed — not verified' : ['Pending', 'Submitted', 'Verification pending'].includes(payment.status) ? 'Outcome pending · auto-checking Horizon' : 'Not chain verified'}</p>{payment.soroban && <p className="mt-1 text-[10px] text-slate-500">Soroban: {payment.soroban.status}{payment.soroban.status === 'Verified' ? ' (contract record only)' : ''}</p>}</td>
          <td className="px-5 py-4">{payment.soroban ? <><StatusBadge status={payment.soroban.status} /><p className="mt-1 max-w-44 truncate font-mono text-[10px] text-slate-500" title={payment.soroban.reference}>{payment.soroban.reference}</p>{payment.soroban.invocationHash && <a className="mt-1 block max-w-44 truncate font-mono text-[10px] text-forest-600 hover:underline" href={stellarExplorer(payment.soroban.invocationHash)} target="_blank" rel="noreferrer">Soroban invocation {payment.soroban.invocationHash.slice(0, 10)}… ↗</a>}<button className="mt-2 text-[11px] font-bold text-forest-700 hover:underline" onClick={() => toggleHistory(payment)}>{historyOpen === payment.id ? 'Hide invocation history' : 'View invocation history'}</button>{historyOpen === payment.id && <div className="mt-2 max-w-64 rounded-lg bg-slate-50 p-2 text-[10px] leading-4 text-slate-600">{historyLoading === payment.id ? 'Loading…' : history?.length ? history.map((invocation) => <div key={invocation.id} className="mb-2 border-b border-slate-200 pb-2 last:border-0"><p className="font-bold">{invocation.status}{invocation.requestedStatus ? ` · requested ${invocation.requestedStatus}` : ''}</p><p className="break-all font-mono">{invocation.invocationHash}</p><p>{formatDate(invocation.createdAt)}{invocation.ledger ? ` · ledger ${invocation.ledger}` : ''}</p>{invocation.error && <p className="text-red-600">{invocation.error}</p>}</div>) : <p>No Soroban invocations recorded.</p>}</div>}</> : <span className="text-xs text-slate-400">{isDirectPayment(payment) ? 'No Soroban reference for direct payments' : 'No Soroban reference recorded'}<span className="mt-1 block font-mono text-[10px] text-slate-500">Payment ID: {payment.id}</span></span>}</td>
          <td className="px-5 py-4 text-xs text-slate-500"><p>Created {formatDate(payment.createdAt)}</p>{payment.updatedAt && <p className="mt-1 text-[10px] text-slate-400">Updated {formatDate(payment.updatedAt)}</p>}</td>
          {role === 'consumer' && <td className="px-5 py-4"><div className="flex max-w-44 flex-col gap-2">{canCheck && <button className="btn-ghost !px-3 !py-1.5 !text-xs" disabled={checking === payment.id} onClick={() => reconcile(payment)}>{checking === payment.id ? 'Checking…' : 'Check Horizon'}</button>}{canCheckBoth && <button className="btn-ghost !px-3 !py-1.5 !text-xs" disabled={checking === payment.id} onClick={() => reconcile(payment, true)}>{checking === payment.id ? 'Checking…' : 'Check Horizon + Soroban'}</button>}{canRecordSoroban && <button className="btn-ghost !px-3 !py-1.5 !text-xs" disabled={checking === payment.id} onClick={() => recordSoroban(payment)}>{checking === payment.id ? 'Submitting…' : 'Record Soroban reference'}</button>}{!canCheck && !canRecordSoroban && <span className="text-xs text-slate-400">—</span>}</div></td>}
        </tr>;
      })}</tbody></table></div>
      </> : <EmptyState title="No payment records yet"><p>Payment records appear after a request-linked demo/Testnet payment or a direct provider Testnet payment.</p></EmptyState>}
      <div className="mt-5 rounded-xl bg-amber-50 p-4 text-xs leading-5 text-amber-900"><strong>Important:</strong> Demo records are not payments. Stellar Testnet values are simulated and have no naira settlement value. Horizon verification confirms a chain transaction only; Soroban verification confirms only its contract record. Neither confirms provider receipt outside the chain or electricity delivery. “Verification pending” means the outcome is unknown, not failed.</div>
    </>}
  </DashboardShell>;
}
