import { useCallback, useEffect, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { DashboardShell } from '../components/DashboardShell';
import { EmptyState, ErrorState, Loading, PageHeader, StatCard, StatusBadge } from '../components/ui';
import { useAuth } from '../lib/auth';
import { api, formatDate, formatNGN } from '../lib/api';
import type { Payment, PaymentStatus } from '../lib/types';

interface ReconcileResult { payment: Payment; message?: string; }

export default function PaymentsPage({ role }: { role: 'consumer' | 'provider' }) {
  const { user } = useAuth();
  const [payments, setPayments] = useState<Payment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [checking, setChecking] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try { const result = await api<{ payments: Payment[] }>('/payments'); setPayments(result.payments); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Payments could not be loaded.'); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { if (user?.role === role) load(); }, [user, role, load]);

  const reconcile = async (payment: Payment) => {
    if (!payment.stellarTxHash) return;
    setChecking(payment.id); setError(''); setNotice('');
    try {
      const result = await api<ReconcileResult>(`/payments/${payment.id}/stellar/reconcile`, { method: 'POST' });
      setPayments((current) => current.map((item) => item.id === payment.id ? result.payment : item));
      setNotice(result.message || `Transaction ${result.payment.status}.`);
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Horizon reconciliation failed.'); }
    finally { setChecking(null); }
  };

  if (!user) return <Navigate to="/signin" replace />;
  if (user.role !== role) return <Navigate to={user.role === 'admin' ? '/admin' : user.role === 'provider' ? '/provider' : '/dashboard'} replace />;
  const unresolved = (status: PaymentStatus) => ['Pending', 'Submitted', 'Verification pending', 'Failed'].includes(status);
  return <DashboardShell>
    <PageHeader eyebrow={role === 'consumer' ? 'Payments & transaction history' : 'Provider transactions'} title={role === 'consumer' ? 'Payment records' : 'Customer transactions'} description="Demo records and Stellar Testnet transactions are deliberately separated. A verified transaction is not proof of electricity delivery." />
    {notice && <p className="mb-4 rounded-xl bg-amber-50 p-3 text-xs leading-5 text-amber-800" role="status">{notice}</p>}
    {loading ? <Loading label="Loading payment records…" /> : error && !payments.length ? <ErrorState message={error} retry={load} /> : <>
      {error && <p className="mb-4 rounded-xl bg-red-50 p-3 text-xs text-red-700" role="alert">{error}</p>}
      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <StatCard label="Verified Testnet" value={payments.filter((payment) => payment.status === 'Verified').length} detail="Blockchain-verified" />
        <StatCard label="Demo records" value={payments.filter((payment) => payment.demo).length} detail="No blockchain payment" />
        <StatCard label="Pending / uncertain / failed" value={payments.filter((payment) => unresolved(payment.status)).length} detail="Not proof of delivery" />
      </div>
      {payments.length ? <div className="card overflow-x-auto"><table className="w-full min-w-[850px] text-left text-sm"><thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-400"><tr><th className="px-5 py-4">Reference</th><th className="px-5 py-4">Plan / request</th><th className="px-5 py-4">Amount</th><th className="px-5 py-4">Network / asset</th><th className="px-5 py-4">Status</th><th className="px-5 py-4">Date</th>{role === 'consumer' && <th className="px-5 py-4">Horizon</th>}</tr></thead><tbody className="divide-y divide-slate-100">{payments.map((payment) => {
        const canCheck = role === 'consumer' && Boolean(payment.stellarTxHash) && payment.status !== 'Refunded';
        return <tr key={payment.id}>
          <td className="px-5 py-4"><p className="font-mono text-xs font-bold text-forest-800">{payment.id}</p>{payment.stellarTxHash && (payment.status === 'Verified' || payment.status === 'Failed' ? <a className="mt-1 block max-w-44 truncate font-mono text-[10px] text-forest-600 hover:underline" href={`https://stellar.expert/explorer/testnet/tx/${payment.stellarTxHash}`} target="_blank" rel="noreferrer">{payment.stellarTxHash} ↗</a> : <p className="mt-1 max-w-44 truncate font-mono text-[10px] text-slate-400" title={payment.stellarTxHash}>{payment.stellarTxHash}</p>)}</td>
          <td className="px-5 py-4"><p className="text-xs font-semibold text-slate-700">{payment.planName}</p><p className="mt-1 font-mono text-[10px] text-slate-400">{payment.requestId}</p></td>
          <td className="px-5 py-4"><p className="font-bold text-slate-800">{payment.demo ? formatNGN(payment.amountNGN) : payment.amountAsset}</p><p className="mt-1 text-xs text-slate-400">{payment.demo ? `${payment.amountAsset} · reference only` : `${formatNGN(payment.amountNGN)} plan reference`}</p></td>
          <td className="px-5 py-4 text-xs capitalize text-slate-600">{payment.network}<br />{payment.asset}</td>
          <td className="px-5 py-4"><StatusBadge status={payment.status} />{payment.demo && <p className="mt-1 text-[10px] text-amber-600">Not verified on-chain</p>}{payment.status === 'Verification pending' && <p className="mt-1 text-[10px] text-amber-600">Outcome unknown; not verified</p>}</td>
          <td className="px-5 py-4 text-xs text-slate-500">{formatDate(payment.updatedAt || payment.createdAt)}</td>
          {role === 'consumer' && <td className="px-5 py-4">{canCheck ? <button className="btn-ghost !px-3 !py-1.5 !text-xs" disabled={checking === payment.id} onClick={() => reconcile(payment)}>{checking === payment.id ? 'Checking…' : 'Check Horizon'}</button> : <span className="text-xs text-slate-400">—</span>}</td>}
        </tr>;
      })}</tbody></table></div> : <EmptyState title="No payment records yet"><p>Payment options appear on accepted or active connection requests.</p></EmptyState>}
      <div className="mt-5 rounded-xl bg-amber-50 p-4 text-xs leading-5 text-amber-900"><strong>Important:</strong> Demo records are not payments. Stellar verification confirms a chain transaction only; it does not confirm naira settlement, provider receipt outside the chain, or electricity delivery. “Verification pending” means the outcome is unknown, not failed.</div>
    </>}
  </DashboardShell>;
}
