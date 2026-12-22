import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Layout } from '../components/Layout';
import { LocationPicker } from '../components/LocationPicker';
import { ProviderCard } from '../components/ProviderCard';
import { DemoNotice, DemoProviderBadge, EmptyState, ErrorState, Loading, Modal, PageHeader, TestnetDemoBadge } from '../components/ui';
import { useAuth } from '../lib/auth';
import { api, formatNGN } from '../lib/api';
import { locationLabel, providerLocations } from '../lib/providerCoverage';
import type { ProjectStatus, Provider } from '../lib/types';

const categories = ['Solar', 'Mini-grid', 'Independent Power Producer', 'Commercial & Industrial', 'Battery-backed'];
const projectStatuses: ProjectStatus[] = ['operational', 'completed', 'ongoing', 'under construction', 'planned', 'regulatory-recorded'];
const statusLabel = (status: ProjectStatus) => status === 'ongoing' ? 'Ongoing' : status === 'under construction' ? 'Under construction' : status === 'regulatory-recorded' ? 'Regulatory-recorded' : status.charAt(0).toUpperCase() + status.slice(1);

export default function MarketplacePage() {
  const { user } = useAuth();
  const [state, setState] = useState(user?.state || '');
  const [city, setCity] = useState(user?.city || '');
  const [evidenceState, setEvidenceState] = useState('');
  const [lga, setLga] = useState('');
  const [community, setCommunity] = useState('');
  const [projectStatus, setProjectStatus] = useState('');
  const [category, setCategory] = useState('');
  const [availability, setAvailability] = useState('');
  const [customer, setCustomer] = useState('');
  const [billing, setBilling] = useState('');
  const [providers, setProviders] = useState<Provider[]>([]);
  const [allProviders, setAllProviders] = useState<Provider[]>([]);
  const [demo, setDemo] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [compareOpen, setCompareOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true); setError(''); setDemo(false);
    const query = new URLSearchParams();
    if (state) query.set('state', state);
    if (city) query.set('city', city);
    if (evidenceState) query.set('evidenceState', evidenceState);
    if (lga) query.set('lga', lga);
    if (community) query.set('community', community);
    if (projectStatus) query.set('projectStatus', projectStatus);
    if (category) query.set('category', category);
    if (availability) query.set('availability', availability);
    if (customer) query.set('customer', customer);
    if (billing) query.set('billing', billing);
    // `state` is the request-location filter. Evidence state has its own query
    // key so the two concepts remain independently selectable.
    try {
      const result = await api<{ providers: Provider[]; demo?: boolean }>(`/providers?${query}`);
      setProviders(result.providers);
      setDemo(result.demo === true || result.providers.some((provider) => provider.demo));
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Unable to load providers.'); }
    finally { setLoading(false); }
  }, [state, city, evidenceState, lga, community, projectStatus, category, availability, customer, billing]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    api<{ providers: Provider[] }>('/providers').then((result) => setAllProviders(result.providers)).catch(() => setAllProviders([]));
  }, []);

  const evidenceOptions = useMemo(() => {
    const locations = allProviders.flatMap(providerLocations);
    const unique = (values: Array<string | undefined>) => [...new Set(values.filter((value): value is string => Boolean(value)))].sort((a, b) => a.localeCompare(b));
    return {
      states: unique(locations.map((location) => location.state)),
      lgas: unique(locations.map((location) => location.lga)),
      communities: unique(locations.map((location) => location.community)),
    };
  }, [allProviders]);

  const compared = useMemo(() => providers.filter((provider) => compareIds.includes(provider.id)), [providers, compareIds]);
  const toggleCompare = (id: string) => setCompareIds((current) => current.includes(id) ? current.filter((item) => item !== id) : current.length < 3 ? [...current, id] : current);
  const clearFilters = () => {
    setState(''); setCity(''); setEvidenceState(''); setLga(''); setCommunity(''); setProjectStatus('');
    setCategory(''); setAvailability(''); setCustomer(''); setBilling('');
  };
  const hasEvidenceFilter = Boolean(evidenceState || lga || community || projectStatus);

  return <Layout><div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
    <PageHeader eyebrow="Electricity marketplace" title="Find power that serves your location." description="Compare provider listings by service, price, documented project evidence and current availability. Evidence is not a guarantee of connection or delivery." actions={compareIds.length > 0 ? <button className="btn-primary" onClick={() => setCompareOpen(true)}>Compare {compareIds.length} provider{compareIds.length > 1 ? 's' : ''}</button> : undefined} />
    {demo && <DemoNotice>Demonstration providers and reviews are labeled individually. Demo verification is not regulatory licensing or independent verification; no electricity delivery is claimed.</DemoNotice>}
    <section className="card mb-6 p-5 sm:p-6">
      <div className="grid gap-5 lg:grid-cols-[1.2fr_2fr] lg:items-end">
        <LocationPicker state={state} city={city} onChange={(nextState, nextCity) => { setState(nextState); setCity(nextCity); }} />
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div><label className="label" htmlFor="category">Service category</label><select id="category" className="input" value={category} onChange={(event) => setCategory(event.target.value)}><option value="">All categories</option>{categories.map((item) => <option key={item}>{item}</option>)}</select></div>
          <div><label className="label" htmlFor="availability">Current availability</label><select id="availability" className="input" value={availability} onChange={(event) => setAvailability(event.target.value)}><option value="">Any availability</option><option value="available">Available</option><option value="unavailable">Unavailable</option></select></div>
          <div><label className="label" htmlFor="customer">Customer type</label><select id="customer" className="input" value={customer} onChange={(event) => setCustomer(event.target.value)}><option value="">Residential + commercial</option><option value="residential">Residential</option><option value="commercial">Commercial</option></select></div>
          <div><label className="label" htmlFor="billing">Subscription type</label><select id="billing" className="input" value={billing} onChange={(event) => setBilling(event.target.value)}><option value="">All pricing models</option><option>Monthly</option><option>Prepaid</option><option>One-time</option></select></div>
        </div>
      </div>
      <div className="mt-5 border-t border-slate-100 pt-4">
        <p className="text-xs font-bold uppercase tracking-wide text-slate-400">Documented project evidence filters</p>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div><label className="label" htmlFor="evidence-state">Evidence state</label><select id="evidence-state" className="input" value={evidenceState} onChange={(event) => setEvidenceState(event.target.value)}><option value="">Any evidence state</option>{evidenceOptions.states.map((item) => <option key={item}>{item}</option>)}</select></div>
          <div><label className="label" htmlFor="evidence-lga">LGA</label><input id="evidence-lga" className="input" list="evidence-lga-options" value={lga} onChange={(event) => setLga(event.target.value)} placeholder="e.g. Lafia" /><datalist id="evidence-lga-options">{evidenceOptions.lgas.map((item) => <option key={item} value={item} />)}</datalist></div>
          <div><label className="label" htmlFor="evidence-community">Community</label><input id="evidence-community" className="input" list="evidence-community-options" value={community} onChange={(event) => setCommunity(event.target.value)} placeholder="e.g. Shimankar" /><datalist id="evidence-community-options">{evidenceOptions.communities.map((item) => <option key={item} value={item} />)}</datalist></div>
          <div><label className="label" htmlFor="project-status">Project status</label><select id="project-status" className="input" value={projectStatus} onChange={(event) => setProjectStatus(event.target.value)}><option value="">Any project status</option>{projectStatuses.map((item) => <option key={item} value={item}>{statusLabel(item)}</option>)}</select></div>
        </div>
      </div>
      <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
        <p className="text-xs text-slate-500">{state ? <>Request location: <strong className="text-forest-700">{city || state}, {state}</strong></> : 'Select a request location to narrow current service matching.'}{hasEvidenceFilter ? ' Evidence filters are shown separately and do not make a project operational.' : ''}</p>
        <button className="text-xs font-bold text-forest-700 hover:text-electric-600" onClick={clearFilters}>Clear filters</button>
      </div>
    </section>
    <div className="mb-6 rounded-2xl border border-slate-200 bg-slate-50 p-4 text-xs leading-5 text-slate-600"><strong>Evidence ≠ availability ≠ verification ≠ payment eligibility.</strong> Planned, ongoing, under-construction, completed and regulatory-recorded projects remain discoverable. Request coverage is separately declared; evidence alone never authorizes a connection request. Real companies remain searchable without being onboarded or payment-enabled.</div>
    {loading ? <Loading label="Finding providers serving your location…" /> : error ? <ErrorState message={error} retry={load} /> : providers.length === 0 ? <EmptyState title="No providers match this location and filters" action={<button className="btn-ghost" onClick={clearFilters}>Clear filters</button>}><p>Try another community, LGA, project status or category. A planned project is not shown as operational coverage.</p></EmptyState> : <>
      <div className="mb-4 flex items-center justify-between"><p className="text-sm font-semibold text-slate-600">{providers.length} provider{providers.length === 1 ? '' : 's'}</p><p className="text-xs text-slate-400">Confirmed prices only; contact the provider for pricing when no plan is listed</p></div>
      <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">{providers.map((provider) => <ProviderCard key={provider.id} provider={provider} compare selected={compareIds.includes(provider.id)} onToggleCompare={() => toggleCompare(provider.id)} />)}</div>
    </>}
    {!user && <div className="mt-8 rounded-2xl bg-forest-50 p-5 text-sm text-forest-800"><strong>Want to save your location and request a connection?</strong><p className="mt-1 text-forest-700/70">Create a consumer account or use a demo consumer account to continue.</p><Link to="/register" className="mt-3 inline-block font-bold underline">Create an account</Link></div>}
  </div>
  {compareOpen && <Modal title="Compare providers" onClose={() => setCompareOpen(false)}><div className="overflow-x-auto"><table className="w-full min-w-[540px] text-left text-sm"><thead className="text-xs uppercase tracking-wide text-slate-400"><tr><th className="pb-3">Provider</th><th className="pb-3">Category</th><th className="pb-3">Documented evidence</th><th className="pb-3">Verification</th><th className="pb-3">Pricing</th></tr></thead><tbody className="divide-y divide-slate-100">{compared.map((provider) => <tr key={provider.id}><td className="py-3"><div className="flex flex-wrap items-center gap-2"><span className="font-bold text-forest-900">{provider.name}</span>{provider.testnetDemo ? <TestnetDemoBadge /> : provider.demo && <DemoProviderBadge />}</div></td><td className="py-3 text-xs">{provider.category}</td><td className="py-3 text-xs">{provider.testnetDemo ? 'Testnet demonstration only' : providerLocations(provider).slice(0, 2).map(locationLabel).join(' · ') || 'No evidence listed'}</td><td className="py-3 text-xs">{provider.verification}</td><td className="py-3 font-bold text-forest-700">{provider.plans.length ? formatNGN(Math.min(...provider.plans.map((plan) => plan.priceNGN))) : 'Contact provider for pricing'}</td></tr>)}</tbody></table></div><p className="mt-4 text-xs leading-5 text-slate-500">Demo records, where present, are labeled individually. Platform verification is not a regulatory licence or independent verification, and no listing proves electricity delivery.</p></Modal>}
  </Layout>;
}
