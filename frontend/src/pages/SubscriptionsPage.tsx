import { useCallback, useEffect, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { DashboardShell } from '../components/DashboardShell';
import { EmptyState, ErrorState, Loading, PageHeader, StatCard, StatusBadge } from '../components/ui';
import { useAuth } from '../lib/auth';
import { api, formatDate, patch } from '../lib/api';
import type { Subscription } from '../lib/types';

export default function SubscriptionsPage({ role }: { role: 'consumer' | 'provider' }) {
  const { user } = useAuth();
  const [subscriptions, setSubscriptions] = useState<Subscription[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const load = useCallback(async () => {
    setLoading(true); setError('');
    try { const result = await api<{ subscriptions: Subscription[] }>('/subscriptions'); setSubscriptions(result.subscriptions); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Subscriptions could not be loaded.'); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { if (user?.role === role) load(); }, [user, role, load]);
  if (!user) return <Navigate to="/signin" replace />;
  if (user.role !== role) return <Navigate to={user.role === 'admin' ? '/signin' : user.role === 'provider' ? '/provider' : '/dashboard'} replace />;
  const update = async (subscription: Subscription, status: Subscription['status']) => {
    setBusy(subscription.id); setError('');
    try { await api(`/subscriptions/${subscription.id}/status`, patch({ status })); await load(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Subscription could not be updated.'); }
    finally { setBusy(''); }
  };
  return <DashboardShell>
    <PageHeader eyebrow={role === 'consumer' ? 'My subscriptions' : 'Customer subscriptions'} title={role === 'consumer' ? 'Your electricity subscriptions' : 'Customer subscriptions'} description="Subscriptions are created only when a provider marks an accepted request as activated. They remain separate from payment and delivery evidence." actions={role === 'consumer' ? <Link to="/marketplace" className="btn-primary">Find a plan</Link> : undefined} />
    {loading ? <Loading label="Loading subscriptions…" /> : <>
      {error && <div className="mb-5"><ErrorState message={error} retry={load} /></div>}
      <div className="mb-6 grid gap-4 sm:grid-cols-3"><StatCard label="Active" value={subscriptions.filter((item) => item.status === 'Active').length} /><StatCard label="Paused" value={subscriptions.filter((item) => item.status === 'Paused').length} /><StatCard label="Ended" value={subscriptions.filter((item) => item.status === 'Ended').length} /></div>
      {subscriptions.length ? <div className="grid gap-4 md:grid-cols-2">{subscriptions.map((subscription) => <article key={subscription.id} className="card p-5">
        <div className="flex items-start justify-between gap-3"><div><h2 className="font-bold text-forest-900">{subscription.planName}</h2><p className="mt-1 text-xs text-slate-400">Request {subscription.requestId}</p></div><StatusBadge status={subscription.status} /></div>
        <dl className="mt-5 space-y-3 text-sm"><div className="flex justify-between gap-3"><dt className="text-slate-400">Started</dt><dd className="font-semibold text-slate-700">{formatDate(subscription.startedAt)}</dd></div><div className="flex justify-between gap-3"><dt className="text-slate-400">Consumer ID</dt><dd className="max-w-40 truncate font-mono text-xs text-slate-600">{subscription.consumerId}</dd></div></dl>
        {role === 'provider' && subscription.status !== 'Ended' && <div className="mt-5 flex flex-wrap gap-2">{subscription.status === 'Active' && <button disabled={busy === subscription.id} className="btn-ghost !px-3 !py-2 !text-xs" onClick={() => update(subscription, 'Paused')}>Pause</button>}{subscription.status === 'Paused' && <button disabled={busy === subscription.id} className="btn-primary !px-3 !py-2 !text-xs" onClick={() => update(subscription, 'Active')}>Resume</button>}<button disabled={busy === subscription.id} className="btn-ghost !px-3 !py-2 !text-xs !text-red-600" onClick={() => update(subscription, 'Ended')}>End subscription</button></div>}
        {role === 'consumer' && subscription.status !== 'Ended' && <button disabled={busy === subscription.id} className="btn-ghost mt-5 !px-3 !py-2 !text-xs !text-red-600" onClick={() => update(subscription, 'Ended')}>End subscription</button>}
        <Link to={role === 'consumer' ? '/requests' : '/provider/requests'} className="mt-5 inline-block text-xs font-bold text-forest-700">View related request →</Link>
      </article>)}</div> : <EmptyState title="No subscriptions yet"><p>{role === 'consumer' ? 'After a provider accepts and activates your request, the subscription will appear here.' : 'Customer subscriptions will appear after you activate an accepted request.'}</p></EmptyState>}
    </>}
  </DashboardShell>;
}
