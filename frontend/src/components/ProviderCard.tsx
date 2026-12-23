import { Link } from 'react-router-dom';
import { formatNGN } from '../lib/api';
import type { Provider } from '../lib/types';
import {
  DemoProviderBadge, NotOnboardedBadge, NotVerifiedBadge, PaymentEligibilityBadge,
  StatusBadge, TestnetDemoBadge,
} from './ui';
import { ProviderEvidence } from './ProviderEvidence';

const categoryStyle: Record<string, string> = {
  Solar: 'bg-amber-100 text-amber-800', 'Mini-grid': 'bg-cyan-100 text-cyan-800',
  'Independent Power Producer': 'bg-violet-100 text-violet-800', 'Commercial & Industrial': 'bg-slate-200 text-slate-700', 'Battery-backed': 'bg-lime-100 text-lime-800',
};

export function ProviderCard({ provider, compare = false, selected = false, onToggleCompare }: { provider: Provider; compare?: boolean; selected?: boolean; onToggleCompare?: () => void }) {
  const startingPrice = provider.plans.length ? Math.min(...provider.plans.map((plan) => plan.priceNGN)) : null;
  const testnetDemo = provider.testnetDemo === true;
  return <article className="card group flex h-full flex-col overflow-hidden transition hover:-translate-y-1 hover:shadow-lg">
    <div className="h-1.5 bg-gradient-to-r from-forest-700 via-electric-500 to-lime-300" />
    <div className="flex flex-1 flex-col p-5 sm:p-6">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-forest-50 text-lg font-black text-forest-700">{provider.name.charAt(0)}</div>
          <div>
            <h3 className="text-lg font-bold text-forest-900">{provider.name}</h3>
            <div className="mt-1 flex flex-wrap gap-2">
              <span className={`badge ${categoryStyle[provider.category] || 'bg-slate-100 text-slate-700'}`}>{provider.category}</span>
              {testnetDemo ? <TestnetDemoBadge /> : provider.demo && <DemoProviderBadge />}
              {!provider.available && <NotOnboardedBadge />}
              {provider.verification !== 'Verified (platform)' && <NotVerifiedBadge />}
            </div>
          </div>
        </div>
        <StatusBadge status={provider.verification} />
      </div>
      <p className="mt-4 line-clamp-3 text-sm leading-6 text-slate-500">{provider.description}</p>
      <div className="mt-4 flex flex-wrap gap-x-4 gap-y-2 text-xs text-slate-500">
        <span className="inline-flex items-center gap-1.5"><span className="text-electric-600">★</span><strong className="text-slate-700">{provider.rating || '—'}</strong> ({provider.reviewCount} reviews)</span>
        <span>{provider.residential ? 'Residential' : ''}{provider.residential && provider.commercial ? ' · ' : ''}{provider.commercial ? 'Commercial' : ''}</span>
      </div>
      <div className="mt-4">
        <p className="text-[11px] font-bold uppercase tracking-wide text-slate-400">{testnetDemo ? 'Demonstration configuration' : 'Documented project evidence'}</p>
        <div className="mt-2"><ProviderEvidence provider={provider} compact /></div>
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        <PaymentEligibilityBadge eligible={provider.paymentEligible} testnetDemo={provider.paymentEligible === true} />
        <span className="badge bg-slate-100 text-slate-600">{provider.available ? 'Listing available' : 'Not currently available'}</span>
      </div>
      <div className="mt-5 flex items-end justify-between border-t border-slate-100 pt-4">
        <div><p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">{startingPrice !== null ? testnetDemo ? 'Illustrative reference' : 'Plans from' : 'Pricing'}</p><p className="mt-1 text-lg font-extrabold text-forest-800">{startingPrice !== null ? formatNGN(startingPrice) : 'Contact provider for pricing'}</p></div>
        <Link to={`/providers/${provider.id}`} className="btn-primary !px-4 !py-2">{startingPrice !== null ? 'View plans' : 'View provider'} <span aria-hidden="true">→</span></Link>
      </div>
      {provider.demo && !testnetDemo && <p className="mt-3 text-[10px] font-semibold uppercase tracking-wide text-slate-400">Fictional demo listing · not independently verified</p>}
      {testnetDemo && <p className="mt-3 text-[10px] font-semibold uppercase tracking-wide text-violet-600">Testnet only · not a real company partnership or electricity delivery</p>}
      {compare && <label className="mt-4 flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-500"><input type="checkbox" className="h-4 w-4 accent-forest-700" checked={selected} onChange={onToggleCompare} /> Add to comparison</label>}
    </div>
  </article>;
}
