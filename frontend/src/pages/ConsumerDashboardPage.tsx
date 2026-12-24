import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { DashboardShell } from '../components/DashboardShell';
import { RequestsList } from '../components/RequestCard';
import { DemoNotice, ErrorState, Loading, PageHeader, StatCard, StatusBadge } from '../components/ui';
import { useAuth } from '../lib/auth';
import { api, formatDate, formatNGN, formatNGNAmount } from '../lib/api';
import type { DashboardData } from '../lib/types';

export default function ConsumerDashboardPage() {
  const { user } = useAuth();
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true); const [error, setError] = useState('');
  const loaded = useRef(false);
  const load = useCallback(async () => {
    if (!loaded.current) setLoading(true);
    setError('');
    try { setData(await api<DashboardData>('/dashboard')); loaded.current = true; }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Dashboard could not be loaded.'); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { if (user?.role === 'consumer') load(); }, [user, load]);
  if (!user) return <Navigate to="/signin" replace />;
  if (user.role !== 'consumer') return <Navigate to={user.role === 'provider' ? '/provider' : '/signin'} replace />;
  return <DashboardShell><PageHeader eyebrow="Consumer dashboard" title={`Hello, ${user.name.split(' ')[0]}.`} description={`Your saved location is ${user.state || 'not set'}${user.city ? `, ${user.city}` : ''}. Discover providers serving that area and track every request.`} actions={<Link to="/marketplace" className="btn-primary">Discover providers</Link>} /><DemoNotice />
    {loading ? <Loading label="Loading your consumer workspace…" /> : error && !loaded.current ? <ErrorState message={error} retry={load} /> : data && <><div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"><StatCard label="Requests" value={data.stats.requests} detail="All connection requests" /><StatCard label="Needs attention" value={data.stats.activeRequests} detail="Accepted or active" /><StatCard label="Active subscriptions" value={data.stats.subscriptions} detail="Provider-activated" /><StatCard label="Payment records" value={data.stats.payments} detail="Demo and Testnet separated" /></div><div className="mt-7 grid gap-6 xl:grid-cols-[1.2fr_.8fr]"><section><div className="mb-4 flex items-center justify-between"><h2 className="text-lg font-bold text-forest-900">Recent requests</h2><Link to="/requests" className="text-xs font-bold text-forest-700">View all →</Link></div><RequestsList requests={data.requests.slice(0, 3)} role="consumer" onChanged={load} showPayment /></section><div className="space-y-6"><section className="card p-5"><h2 className="text-lg font-bold text-forest-900">Subscriptions</h2><div className="mt-4 space-y-3">{data.subscriptions.length ? data.subscriptions.slice(0, 3).map((subscription) => <div key={subscription.id} className="flex items-center justify-between gap-3 rounded-xl bg-forest-50 p-3"><div><p className="text-sm font-bold text-forest-900">{subscription.planName}</p><p className="mt-1 text-xs text-slate-500">Started {formatDate(subscription.startedAt)}</p></div><StatusBadge status={subscription.status} /></div>) : <p className="text-sm text-slate-500">No subscriptions yet. A subscription becomes active after provider activation.</p>}</div><Link to="/subscriptions" className="mt-4 inline-block text-xs font-bold text-forest-700">Manage subscriptions →</Link></section><section className="card p-5"><h2 className="text-lg font-bold text-forest-900">Latest payment records</h2><div className="mt-4 space-y-3">{data.payments.length ? data.payments.slice(0, 3).map((payment) => <div key={payment.id} className="border-b border-slate-100 pb-3 last:border-0"><div className="flex justify-between gap-2"><p className="text-sm font-bold text-slate-800">{payment.demo ? 'Demo record' : payment.paymentType === 'direct' ? `Direct · ${payment.providerName || payment.providerId}` : `${payment.amountAsset} ${payment.asset}`}</p><StatusBadge status={payment.status} /></div><p className="mt-1 text-xs text-slate-500">{payment.stellarNgnEstimate ? <>Indicative NGN estimate: <strong>{formatNGNAmount(payment.stellarNgnEstimate)}</strong> at ₦{payment.stellarNgnEstimateRate}/XLM ({payment.stellarNgnEstimateRateBasis}; demo only) · </> : payment.demo || payment.amountNGN != null ? `${formatNGN(payment.amountNGN)} plan reference · ` : 'No naira reference · '}{formatDate(payment.createdAt)}</p></div>) : <p className="text-sm text-slate-500">No payment records yet.</p>}</div><Link to="/payments" className="mt-4 inline-block text-xs font-bold text-forest-700">View payment history →</Link></section></div></div>{error && <ErrorState message={error} retry={load} />}</>}
  </DashboardShell>;
}
