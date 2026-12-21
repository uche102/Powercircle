import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Layout } from '../components/Layout';
import { LocationPicker } from '../components/LocationPicker';
import { DemoNotice, EmptyState, ErrorState, Loading, Modal, PageHeader, StatusBadge } from '../components/ui';
import { useAuth } from '../lib/auth';
import { api, formatDate, formatNGN, json } from '../lib/api';
import type { ConnectionRequest, Plan, Provider, Review } from '../lib/types';

export default function ProviderDetailsPage() {
  const { id = '' } = useParams();
  const { user } = useAuth();
  const [provider, setProvider] = useState<Provider | null>(null);
  const [reviews, setReviews] = useState<Review[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selectedPlan, setSelectedPlan] = useState<Plan | null>(null);
  const [requestOpen, setRequestOpen] = useState(false);
  const [requestError, setRequestError] = useState('');
  const [state, setState] = useState(user?.state || '');
  const [city, setCity] = useState(user?.city || '');
  const [address, setAddress] = useState('');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [success, setSuccess] = useState<ConnectionRequest | null>(null);
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState('');
  const [reviewMessage, setReviewMessage] = useState('');
  const load = useCallback(async () => {
    setLoading(true); setError('');
    try { const result = await api<{ provider: Provider; reviews: Review[] }>(`/providers/${id}`); setProvider(result.provider); setReviews(result.reviews); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Provider could not be loaded.'); }
    finally { setLoading(false); }
  }, [id]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (user?.state) setState(user.state); if (user?.city) setCity(user.city); }, [user]);
  const openRequest = (plan: Plan) => { setSelectedPlan(plan); setRequestOpen(true); setRequestError(''); setSuccess(null); };
  const submitRequest = async () => {
    if (!selectedPlan || !user) return;
    setSubmitting(true); setRequestError('');
    try { const result = await api<{ request: ConnectionRequest }>('/requests', json({ providerId: provider?.id, planId: selectedPlan.id, state, city, address, note })); setSuccess(result.request); setRequestOpen(false); setAddress(''); setNote(''); }
    catch (reason) { setRequestError(reason instanceof Error ? reason.message : 'Request could not be submitted.'); }
    finally { setSubmitting(false); }
  };
  const submitReview = async () => {
    if (!provider) return; setReviewMessage('');
    try { await api(`/providers/${provider.id}/reviews`, json({ rating: reviewRating, comment: reviewComment })); setReviewComment(''); setReviewMessage('Thank you. Your review has been recorded.'); await load(); }
    catch (reason) { setReviewMessage(reason instanceof Error ? reason.message : 'Review could not be recorded.'); }
  };
  if (loading) return <Layout><Loading label="Loading provider profile…" /></Layout>;
  if (error || !provider) return <Layout><div className="mx-auto max-w-3xl px-4 py-16"><ErrorState message={error || 'Provider not found.'} retry={load} /><Link to="/marketplace" className="mt-5 inline-block text-sm font-bold text-forest-700">← Back to marketplace</Link></div></Layout>;
  const canRequest = user?.role === 'consumer' && provider.available && provider.verification === 'Verified (platform)';
  return <Layout><div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8"><Link to="/marketplace" className="mb-5 inline-block text-sm font-semibold text-slate-500 hover:text-forest-700">← Marketplace</Link><PageHeader eyebrow="Provider profile · demonstration listing" title={provider.name} description={provider.description} actions={<StatusBadge status={provider.verification} />} />
    <DemoNotice>This is a fictional provider profile. Platform verification, where shown, is not a regulatory licence or evidence of actual supply.</DemoNotice>
    {success && <div className="mb-6 rounded-2xl border border-emerald-200 bg-emerald-50 p-5 text-sm text-emerald-900"><p className="font-bold">Request submitted — pending provider review</p><p className="mt-1">Reference {success.id}. Acceptance will not mean that electricity has been physically connected.</p><Link to="/requests" className="mt-3 inline-block font-bold underline">Track this request →</Link></div>}
    {error && <div className="mb-6"><ErrorState message={error} /></div>}
    <div className="grid gap-6 lg:grid-cols-[1fr_340px]"><div className="space-y-6">
      <section className="card p-6"><h2 className="text-xl font-bold text-forest-900">Services & pricing</h2><p className="mt-1 text-xs text-slate-400">Illustrative naira pricing · no live provider integration</p><div className="mt-5 space-y-5">{provider.services.map((service) => <div key={service.id} className="rounded-2xl border border-slate-200 p-5"><div className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="font-bold text-slate-900">{service.name}</h3><p className="mt-1 text-sm text-slate-500">{service.description}</p></div><StatusBadge status={service.available ? 'Active' : 'Suspended'} /></div><div className="mt-4 grid gap-3 md:grid-cols-2">{service.plans.map((plan) => <div key={plan.id} className="rounded-xl bg-forest-50 p-4"><div className="flex items-start justify-between gap-2"><div><p className="font-bold text-forest-900">{plan.name}</p><p className="mt-1 text-xs text-forest-700/70">{plan.billing} · {plan.unit}</p></div><p className="text-lg font-extrabold text-forest-800">{formatNGN(plan.priceNGN)}</p></div><p className="mt-3 text-xs leading-5 text-slate-500">{plan.description}</p><button className="btn-primary mt-4 w-full !py-2" disabled={!canRequest || !service.available} onClick={() => openRequest(plan)}>Request this plan</button></div>)}</div>{!canRequest && <p className="mt-3 text-xs text-amber-700">{user?.role === 'consumer' ? 'This demo listing is not currently open for requests.' : 'Sign in with a consumer account to request a plan.'}</p>}</div>)}</div></section>
      <section className="card p-6"><h2 className="text-xl font-bold text-forest-900">Connection requirements</h2><ul className="mt-4 grid gap-3 sm:grid-cols-2">{provider.requirements.map((requirement) => <li key={requirement} className="flex gap-2 text-sm text-slate-600"><span className="text-electric-600">✓</span>{requirement}</li>)}</ul><div className="mt-5 rounded-xl bg-amber-50 p-4 text-xs leading-5 text-amber-900"><strong>Provider responsibility:</strong> Physical connection, metering, supply and regulatory obligations remain with the relevant provider and authorities.</div></section>
      <section className="card p-6"><div className="flex items-center justify-between"><h2 className="text-xl font-bold text-forest-900">Customer reviews</h2><span className="text-sm font-bold text-forest-700">★ {provider.rating || '—'} · {provider.reviewCount}</span></div><div className="mt-5 space-y-4">{reviews.length ? reviews.map((review) => <div key={review.id} className="border-b border-slate-100 pb-4 last:border-0"><div className="flex justify-between gap-3"><p className="text-sm font-bold text-slate-800">{review.author}</p><span className="text-xs text-amber-500">{'★'.repeat(review.rating)}{'☆'.repeat(5 - review.rating)}</span></div><p className="mt-2 text-sm leading-6 text-slate-500">{review.comment}</p><p className="mt-1 text-[11px] text-slate-400">{formatDate(review.createdAt)} · {review.demo ? 'demo review' : 'consumer review'}</p></div>) : <EmptyState title="No reviews yet" />}</div>{user?.role === 'consumer' && <div className="mt-6 rounded-xl bg-slate-50 p-4"><p className="text-sm font-bold text-slate-700">Leave a demonstration review</p><div className="mt-3 flex gap-2"><select className="input !w-24" value={reviewRating} onChange={(event) => setReviewRating(Number(event.target.value))}>{[5, 4, 3, 2, 1].map((rating) => <option key={rating} value={rating}>{rating} ★</option>)}</select><input className="input" placeholder="Share your experience" value={reviewComment} onChange={(event) => setReviewComment(event.target.value)} /><button className="btn-ghost shrink-0" onClick={submitReview} disabled={reviewComment.trim().length < 3}>Post</button></div>{reviewMessage && <p className="mt-2 text-xs text-forest-700">{reviewMessage}</p>}</div>}</section>
    </div><aside className="space-y-5"><section className="card p-5"><h2 className="text-sm font-bold uppercase tracking-wide text-slate-400">Service coverage</h2><div className="mt-4 space-y-3">{provider.serviceAreas.map((area) => <div key={area.state} className="rounded-xl bg-forest-50 p-3"><p className="text-sm font-bold text-forest-800">{area.state}</p><p className="mt-1 text-xs leading-5 text-forest-700/70">{area.cities.join(', ')}</p></div>)}</div><p className="mt-4 text-xs leading-5 text-slate-400">Coverage is demonstration data. Confirm availability directly with a real provider before making arrangements.</p></section><section className="card p-5"><h2 className="text-sm font-bold uppercase tracking-wide text-slate-400">Verification & regulation</h2><div className="mt-3"><StatusBadge status={provider.verification} /></div><p className="mt-3 text-xs leading-5 text-slate-500">{provider.regulatoryNote}</p><p className="mt-3 text-xs leading-5 text-slate-400">Mini-grid, distribution, solar installation and other energy roles are distinct. Do not infer a licence from this listing.</p></section>{user?.role === 'consumer' && <section className="card p-5"><h2 className="text-sm font-bold text-forest-900">Request at your location</h2><p className="mt-1 text-xs text-slate-400">Used to check provider coverage.</p><div className="mt-4"><LocationPicker state={state} city={city} onChange={(nextState, nextCity) => { setState(nextState); setCity(nextCity); }} label="Request location" idPrefix="provider-location" /></div></section>}</aside></div>
  </div>{requestOpen && selectedPlan && <Modal title={`Request ${selectedPlan.name}`} onClose={() => setRequestOpen(false)}><div className="mb-5 rounded-xl bg-forest-50 p-4"><p className="font-bold text-forest-900">{provider.name}</p><p className="mt-1 text-sm text-forest-700">{formatNGN(selectedPlan.priceNGN)} · {selectedPlan.unit}</p></div><div className="space-y-4"><LocationPicker state={state} city={city} onChange={(nextState, nextCity) => { setState(nextState); setCity(nextCity); }} label="Connection location" idPrefix="request-location" /><div><label className="label" htmlFor="request-address">Service address</label><input id="request-address" className="input" value={address} onChange={(event) => setAddress(event.target.value)} placeholder="Street, area or landmark" /></div><div><label className="label" htmlFor="request-note">Note for provider (optional)</label><textarea id="request-note" className="input" rows={3} value={note} onChange={(event) => setNote(event.target.value)} placeholder="Tell the provider about your connection needs" /></div><p className="text-xs leading-5 text-slate-500">Submitting creates a pending request. It does not confirm a connection, payment or electricity delivery.</p>{requestError && <p className="rounded-lg bg-red-50 p-3 text-xs text-red-700" role="alert">{requestError}</p>}<button className="btn-primary w-full" disabled={submitting || address.trim().length < 5 || !state || !city} onClick={submitRequest}>{submitting ? 'Submitting…' : 'Submit connection request'}</button></div></Modal>}</Layout>;
}
