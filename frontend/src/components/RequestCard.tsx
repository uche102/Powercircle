import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, formatDate, patch } from '../lib/api';
import type { ConnectionRequest, RequestStatus, Role } from '../lib/types';
import { PaymentPanel } from './PaymentPanel';
import { StatusBadge } from './ui';

export function RequestCard({ request, role, onChanged, showPayment = false }: { request: ConnectionRequest; role: Role; onChanged: () => void; showPayment?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const transition = async (status: RequestStatus) => {
    setBusy(true); setError('');
    try { await api(`/requests/${request.id}/status`, patch({ status })); onChanged(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Status update failed.'); }
    finally { setBusy(false); }
  };
  const providerActions: Partial<Record<RequestStatus, RequestStatus[]>> = {
    Pending: ['Accepted', 'Rejected'], Accepted: ['Active', 'Completed', 'Cancelled'], Active: ['Completed', 'Cancelled'],
  };
  const actions = role === 'provider' ? providerActions[request.status] || [] : role === 'consumer' && ['Pending', 'Accepted'].includes(request.status) ? ['Cancelled' as RequestStatus] : [];
  return <article className="card p-5"><div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start"><div><div className="flex flex-wrap items-center gap-2"><h3 className="font-bold text-forest-900">{request.planName}</h3><StatusBadge status={request.status} /></div><p className="mt-1 text-sm text-slate-500">{role === 'consumer' ? request.providerName : request.consumerName} · {request.city}, {request.state}</p><p className="mt-1 text-[11px] text-slate-400">Reference {request.id} · {formatDate(request.createdAt)}</p></div><div className="text-right text-xs text-slate-400">{request.address}</div></div><Link to={`/requests/${request.id}`} className="mt-3 inline-block text-xs font-bold text-forest-700 underline">Track & chat →</Link>{request.note && <p className="mt-3 rounded-lg bg-slate-50 p-3 text-xs text-slate-500">Note: {request.note}</p>}{error && <p className="mt-3 text-xs text-red-600">{error}</p>}{actions.length > 0 && <div className="mt-4 flex flex-wrap gap-2">{actions.map((status) => <button key={status} disabled={busy} className={status === 'Accepted' || status === 'Active' || status === 'Completed' ? 'btn-primary !px-3 !py-1.5 !text-xs' : 'btn-ghost !px-3 !py-1.5 !text-xs'} onClick={() => transition(status)}>{status === 'Accepted' ? 'Accept request' : status === 'Active' ? 'Mark provider-activated' : status === 'Rejected' ? 'Reject' : status === 'Completed' ? 'Mark completed' : 'Cancel request'}</button>)}</div>}{showPayment && <PaymentPanel request={request} onRefresh={onChanged} />}{request.status === 'Accepted' && <p className="mt-3 text-[11px] leading-4 text-amber-700">Accepted means the provider agreed to the request. It does not assert that a physical connection or supply has occurred.</p>}</article>;
}

export function RequestsList({ requests, role, onChanged, showPayment = false, emptyTitle = 'No requests yet' }: { requests: ConnectionRequest[]; role: Role; onChanged: () => void; showPayment?: boolean; emptyTitle?: string }) {
  if (!requests.length) return <div className="card p-8 text-center text-sm text-slate-500"><p className="font-bold text-forest-900">{emptyTitle}</p><p className="mt-2">{role === 'consumer' ? 'Discover a provider and request a plan to get started.' : 'Customer requests will appear here.'}</p>{role === 'consumer' && <Link to="/marketplace" className="btn-primary mt-5">Discover providers</Link>}</div>;
  return <div className="space-y-4">{requests.map((request) => <RequestCard key={request.id} request={request} role={role} onChanged={onChanged} showPayment={showPayment} />)}</div>;
}
