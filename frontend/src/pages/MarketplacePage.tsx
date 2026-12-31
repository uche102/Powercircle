import { useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Layout } from '../components/Layout';
import { LocationPicker } from '../components/LocationPicker';
import { ProviderCard } from '../components/ProviderCard';
import { DemoNotice, DemoProviderBadge, EmptyState, ErrorState, Loading, Modal, PageHeader, TestnetDemoBadge } from '../components/ui';
import { useAuth } from '../lib/auth';
import { api, formatNGN } from '../lib/api';
import { locationLabel, providerLocations } from '../lib/providerCoverage';
import type { Provider } from '../lib/types';

export default function MarketplacePage() {
  const { user } = useAuth();
  const [state, setState] = useState(user?.state || '');
  const [billing, setBilling] = useState('');
  const [providers, setProviders] = useState<Provider[]>([]);
  const [demo, setDemo] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [hasSearched, setHasSearched] = useState(false);
  const [searchedState, setSearchedState] = useState('');
  const [searchedBilling, setSearchedBilling] = useState('');
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [compareOpen, setCompareOpen] = useState(false);

  const runSearch = async () => {
    if (!state) return;
    setLoading(true); setError(''); setDemo(false);
    const query = new URLSearchParams({ state });
    if (billing) query.set('billing', billing);
    try {
      const result = await api<{ providers: Provider[]; demo?: boolean }>(`/providers?${query}`);
      setProviders(result.providers);
      setDemo(result.demo === true || result.providers.some((provider) => provider.demo));
      setSearchedState(state); setSearchedBilling(billing); setHasSearched(true);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to search provider listings.');
    } finally { setLoading(false); }
  };
  const search = (event: FormEvent<HTMLFormElement>) => { event.preventDefault(); void runSearch(); };

  const compared = useMemo(() => providers.filter((provider) => compareIds.includes(provider.id)), [providers, compareIds]);
  const toggleCompare = (id: string) => setCompareIds((current) => current.includes(id) ? current.filter((item) => item !== id) : current.length < 3 ? [...current, id] : current);
  const clearSearch = () => {
    setState(''); setBilling(''); setProviders([]); setError(''); setDemo(false); setHasSearched(false); setSearchedState(''); setSearchedBilling('');
  };
  const searchChanged = hasSearched && (state !== searchedState || billing !== searchedBilling);

  return <Layout><div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
    <PageHeader eyebrow="Electricity marketplace" title="Find power companies in your state." description="Choose a state and, if useful, a subscription type. You do not need to provide a city, street address, or exact consumer location to search." actions={compareIds.length > 0 ? <button className="btn-primary" onClick={() => setCompareOpen(true)}>Compare {compareIds.length} provider{compareIds.length > 1 ? 's' : ''}</button> : undefined} />
    {demo && <DemoNotice>Demonstration providers and reviews are labeled individually. Demo verification is not regulatory licensing or independent verification; no electricity delivery is claimed.</DemoNotice>}
    <section className="card mb-6 p-5 sm:p-6">
      <form onSubmit={search}>
        <div className="grid gap-5 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
          <LocationPicker state={state} city="" stateOnly label="Search location" idPrefix="marketplace-location" onChange={(nextState) => setState(nextState)} />
          <div><label className="label" htmlFor="billing">Subscription type</label><select id="billing" className="input" value={billing} onChange={(event) => setBilling(event.target.value)}><option value="">Any subscription type</option><option value="Monthly">Monthly</option><option value="Prepaid">Prepaid</option><option value="One-time">One-time</option></select></div>
          <button type="submit" className="btn-primary sm:min-w-32" disabled={loading || !state}>{loading ? 'Searching…' : 'Search'}</button>
        </div>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
          <p className="text-xs leading-5 text-slate-500">Search checks the provider listings’ declared coverage in the selected state. No city or service address is needed.</p>
          {(state || billing || hasSearched) && <button type="button" className="text-xs font-bold text-forest-700 hover:text-electric-600" onClick={clearSearch}>Clear search</button>}
        </div>
      </form>
    </section>
    <div className="mb-6 rounded-2xl border border-slate-200 bg-slate-50 p-4 text-xs leading-5 text-slate-600"><strong>Listings and subscription plans are separate.</strong> A provider can appear in state results even if it has not published a subscription plan. Provider coverage, onboarding, verification and electricity delivery are not guaranteed by a search result.</div>
    {loading ? <Loading label={`Searching provider listings${state ? ` in ${state}` : ''}…`} /> : error ? <ErrorState message={error} retry={() => { void runSearch(); }} /> : !hasSearched ? <EmptyState title="Choose a state to search"><p>Select a state and press Search to find the listed companies with declared coverage there.</p></EmptyState> : searchChanged ? <EmptyState title="Search options changed"><p>Press Search to update results for {state || 'your selected state'}{billing ? ` and ${billing.toLowerCase()} subscriptions` : ''}.</p></EmptyState> : providers.length === 0 ? <EmptyState title={`No provider listings found in ${searchedState}`} action={<button className="btn-ghost" onClick={clearSearch}>Clear search</button>}><p>{searchedBilling ? `No listings with a published ${searchedBilling.toLowerCase()} plan matched this state. Try “Any subscription type” to see all listed companies with state coverage.` : 'Try another state. Search results are based on provider-declared state coverage.'}</p></EmptyState> : <>
      <div className="mb-4 flex items-center justify-between"><p className="text-sm font-semibold text-slate-600">{providers.length} provider listing{providers.length === 1 ? '' : 's'} in {searchedState}</p><p className="text-xs text-slate-400">{searchedBilling ? `${searchedBilling} subscription type` : 'All subscription types'}</p></div>
      <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">{providers.map((provider) => <ProviderCard key={provider.id} provider={provider} compare selected={compareIds.includes(provider.id)} onToggleCompare={() => toggleCompare(provider.id)} />)}</div>
    </>}
    <div className="mt-8 rounded-2xl bg-forest-50 p-5 text-sm text-forest-800"><strong>Not sure how much electricity your home needs?</strong><p className="mt-1 text-forest-700/70">Use the free household planner before comparing options. No account required.</p><Link to="/energy-planner" className="mt-3 inline-block font-bold underline">Open the energy planner →</Link></div>
  </div>
  {compareOpen && <Modal title="Compare providers" onClose={() => setCompareOpen(false)}><div className="overflow-x-auto"><table className="w-full min-w-[540px] text-left text-sm"><thead className="text-xs uppercase tracking-wide text-slate-400"><tr><th className="pb-3">Provider</th><th className="pb-3">Category</th><th className="pb-3">Documented evidence</th><th className="pb-3">Verification</th><th className="pb-3">Pricing</th></tr></thead><tbody className="divide-y divide-slate-100">{compared.map((provider) => <tr key={provider.id}><td className="py-3"><div className="flex flex-wrap items-center gap-2"><span className="font-bold text-forest-900">{provider.name}</span>{provider.testnetDemo ? <TestnetDemoBadge /> : provider.demo && <DemoProviderBadge />}</div></td><td className="py-3 text-xs">{provider.category}</td><td className="py-3 text-xs">{provider.testnetDemo ? 'Testnet demonstration only' : providerLocations(provider).slice(0, 2).map(locationLabel).join(' · ') || 'No evidence listed'}</td><td className="py-3 text-xs">{provider.verification}</td><td className="py-3 font-bold text-forest-700">{provider.plans.length ? formatNGN(Math.min(...provider.plans.map((plan) => plan.priceNGN))) : 'Contact provider for pricing'}</td></tr>)}</tbody></table></div><p className="mt-4 text-xs leading-5 text-slate-500">Demo records, where present, are labeled individually. Platform verification is not a regulatory licence or independent verification, and no listing proves electricity delivery.</p></Modal>}
  </Layout>;
}
