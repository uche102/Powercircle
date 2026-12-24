import { useCallback, useEffect, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { DashboardShell } from '../components/DashboardShell';
import { RequestsList } from '../components/RequestCard';
import { DemoNotice, ErrorState, Loading, PageHeader } from '../components/ui';
import { useAuth } from '../lib/auth';
import { api } from '../lib/api';
import type { ConnectionRequest } from '../lib/types';

export default function ProviderRequestsPage() {
  const { user } = useAuth(); const [requests, setRequests] = useState<ConnectionRequest[]>([]); const [loading, setLoading] = useState(true); const [error, setError] = useState(''); const [filter, setFilter] = useState('');
  const load = useCallback(async () => { setLoading(true); setError(''); try { const result = await api<{ requests: ConnectionRequest[] }>('/requests'); setRequests(result.requests); } catch (reason) { setError(reason instanceof Error ? reason.message : 'Requests could not be loaded.'); } finally { setLoading(false); } }, []);
  useEffect(() => { if (user?.role === 'provider') load(); }, [user, load]);
  if (!user) return <Navigate to="/signin" replace />; if (user.role !== 'provider') return <Navigate to={user.role === 'admin' ? '/signin' : '/dashboard'} replace />;
  const visible = filter ? requests.filter((request) => request.status === filter) : requests;
  return <DashboardShell><PageHeader eyebrow="Customer request management" title="Customer requests" description="Accept, reject, activate, complete or cancel requests. Activation creates a subscription; it does not assert physical connection." /><DemoNotice /><div className="mb-5 flex flex-wrap gap-2">{['', 'Pending', 'Accepted', 'Active', 'Completed', 'Cancelled', 'Rejected'].map((status) => <button key={status} className={`rounded-full px-3 py-1.5 text-xs font-semibold ${filter === status ? 'bg-forest-700 text-white' : 'bg-white text-slate-500 ring-1 ring-slate-200'}`} onClick={() => setFilter(status)}>{status || 'All requests'}</button>)}</div>{loading ? <Loading label="Loading customer requests…" /> : error ? <ErrorState message={error} retry={load} /> : <RequestsList requests={visible} role="provider" onChanged={load} emptyTitle="No customer requests in this view" />}</DashboardShell>;
}
