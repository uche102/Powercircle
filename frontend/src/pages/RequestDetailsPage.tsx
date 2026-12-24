import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, Navigate, useParams } from 'react-router-dom';
import { DashboardShell } from '../components/DashboardShell';
import { DemoNotice, ErrorState, Loading, PageHeader, StatusBadge } from '../components/ui';
import { useAuth } from '../lib/auth';
import { api, formatDate, json } from '../lib/api';
import type { ConnectionRequest, RequestMessage, RequestStatus } from '../lib/types';

const progress: Array<{ status: RequestStatus; label: string }> = [
  { status: 'Pending', label: 'Request submitted' },
  { status: 'Accepted', label: 'Provider accepted' },
  { status: 'Active', label: 'Marked active' },
  { status: 'Completed', label: 'Completed' },
];

export default function RequestDetailsPage() {
  const { id = '' } = useParams();
  const { user } = useAuth();
  const [request, setRequest] = useState<ConnectionRequest | null>(null);
  const [providerPhone, setProviderPhone] = useState('');
  const [messages, setMessages] = useState<RequestMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [chatError, setChatError] = useState('');
  const [chatAvailable, setChatAvailable] = useState<boolean | null>(null);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);

  const loadRequest = useCallback(async () => {
    setError('');
    try {
      const result = await api<{ requests: ConnectionRequest[] }>('/requests');
      const found = result.requests.find((item) => item.id === id);
      if (!found) throw new Error('Request not found or you do not have access to it.');
      setRequest(found);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Request could not be loaded.');
    } finally { setLoading(false); }
  }, [id]);

  const loadMessages = useCallback(async () => {
    try {
      const result = await api<{ messages: RequestMessage[] }>(`/requests/${id}/messages`);
      setMessages(result.messages); setChatAvailable(true); setChatError('');
    } catch (reason) {
      setChatAvailable(false);
      setChatError(reason instanceof Error ? reason.message : 'Conversation could not be loaded.');
    }
  }, [id]);

  useEffect(() => { void loadRequest(); void loadMessages(); }, [loadRequest, loadMessages]);
  useEffect(() => {
    if (!request || user?.role !== 'consumer') { setProviderPhone(''); return; }
    let active = true;
    setProviderPhone('');
    api<{ phoneNumber?: string }>(`/providers/${request.providerId}/contact`)
      .then((result) => { if (active) setProviderPhone(result.phoneNumber || ''); })
      .catch(() => { if (active) setProviderPhone(''); });
    return () => { active = false; };
  }, [request?.providerId, user?.role]);
  useEffect(() => {
    if (chatAvailable !== true) return;
    const timer = window.setInterval(() => { void loadMessages(); }, 8000);
    return () => window.clearInterval(timer);
  }, [chatAvailable, loadMessages]);

  const send = async (event: FormEvent) => {
    event.preventDefault();
    if (!draft.trim()) return;
    setSending(true); setChatError('');
    try {
      const result = await api<{ message: RequestMessage }>(`/requests/${id}/messages`, json({ body: draft }));
      setMessages((current) => [...current, result.message]); setDraft(''); setChatAvailable(true);
    } catch (reason) {
      setChatError(reason instanceof Error ? reason.message : 'Message could not be sent.');
    } finally { setSending(false); }
  };

  if (!user) return <Navigate to="/signin" replace />;
  if (user.role === 'admin') return <Navigate to="/signin" replace />;
  const backTo = user.role === 'provider' ? '/provider/requests' : '/requests';
  if (loading) return <DashboardShell><Loading label="Loading request…" /></DashboardShell>;
  if (error || !request) return <DashboardShell><ErrorState message={error || 'Request not found.'} /><Link to={backTo} className="mt-4 inline-block text-sm font-bold text-forest-700">← Back to requests</Link></DashboardShell>;

  const terminal = request.status === 'Rejected' || request.status === 'Cancelled';
  const currentStep = progress.findIndex((step) => step.status === request.status);
  const isDone = (index: number) => !terminal && currentStep >= index;

  return <DashboardShell>
    <Link to={backTo} className="mb-4 inline-block text-sm font-semibold text-slate-500 hover:text-forest-700">← Back to requests</Link>
    <PageHeader eyebrow={request.testnetDemo ? 'Testnet demonstration request' : 'Connection request'} title={request.planName} description={`${request.providerName} · ${request.city}, ${request.state}`} actions={<StatusBadge status={request.status} />} />
    {request.testnetDemo && <DemoNotice>This is a platform-owned Testnet demonstration workflow, not an electricity order or provider commitment.</DemoNotice>}

    <section className="card mb-6 p-6" aria-label="Request tracking">
      <h2 className="text-lg font-bold text-forest-900">Request tracking</h2>
      <p className="mt-1 text-xs text-slate-500">Reference {request.id} · Submitted {formatDate(request.createdAt)} · Last updated {formatDate(request.updatedAt)}</p>
      {terminal ? <p className="mt-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Request {request.status.toLowerCase()}. This is the latest recorded status.</p> : <ol className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{progress.map((step, index) => <li key={step.status} className={`rounded-xl border p-4 ${isDone(index) ? 'border-emerald-200 bg-emerald-50' : 'border-slate-200 bg-slate-50'}`}><p className="text-xs font-bold uppercase tracking-wide text-slate-400">Step {index + 1}</p><p className={`mt-2 text-sm font-bold ${isDone(index) ? 'text-emerald-800' : 'text-slate-500'}`}>{step.label}</p><p className="mt-1 text-[11px] text-slate-400">{isDone(index) ? (step.status === request.status ? 'Current status' : 'Recorded as reached') : 'Not reached'}</p></li>)}</ol>}
      <p className="mt-4 text-xs leading-5 text-amber-700">Request status is not proof of physical connection, electricity delivery, or payment settlement.</p>
    </section>

    <section className="card p-6" aria-label="Request conversation">
      <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-lg font-bold text-forest-900">In-app chat</h2><p className="mt-1 text-xs text-slate-500">Messages are visible only to the consumer and provider on this request.</p>{user.role === 'consumer' && <p className="mt-2 text-xs text-slate-600">{providerPhone ? <>Provider-supplied phone: <a className="font-bold text-forest-700 underline" href={`tel:${providerPhone.replace(/[^+0-9]/g, '')}`}>{providerPhone}</a></> : 'No phone number supplied. Continue chatting here.'}</p>}</div><button type="button" className="btn-ghost !px-3 !py-2 !text-xs" onClick={() => { void loadMessages(); }}>Refresh</button></div>
      {chatError && <p className="mt-4 rounded-lg bg-amber-50 p-3 text-xs leading-5 text-amber-900" role="status">{chatError}</p>}
      {!chatError && messages.length === 0 && <p className="mt-4 rounded-lg bg-slate-50 p-4 text-sm text-slate-500">No messages yet. Send a message to start the conversation.</p>}
      {messages.length > 0 && <ol className="mt-4 max-h-96 space-y-3 overflow-y-auto">{messages.map((message) => <li key={message.id} className={`rounded-xl p-4 ${message.senderId === user.id ? 'ml-6 bg-forest-50' : 'mr-6 bg-slate-50'}`}><div className="flex justify-between gap-3"><p className="text-xs font-bold text-forest-800">{message.senderId === user.id ? 'You' : message.senderName}</p><time className="text-[10px] text-slate-400">{formatDate(message.createdAt)}</time></div><p className="mt-2 whitespace-pre-wrap break-words text-sm leading-6 text-slate-700">{message.body}</p></li>)}</ol>}
      {['Rejected', 'Completed', 'Cancelled'].includes(request.status) ? <p className="mt-4 text-xs text-slate-500">This conversation is read-only because the request is closed.</p> : <form onSubmit={send} className="mt-5"><label htmlFor="request-message" className="label">Message</label><textarea id="request-message" className="input" rows={3} maxLength={2000} value={draft} onChange={(event) => setDraft(event.target.value)} placeholder="Write a message about this request" /><div className="mt-3 flex items-center justify-between gap-3"><span className="text-[11px] text-slate-400">{draft.length}/2000</span><button className="btn-primary" disabled={sending || !draft.trim()}>{sending ? 'Sending…' : 'Send message'}</button></div></form>}
    </section>
  </DashboardShell>;
}
