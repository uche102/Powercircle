import type { Provider } from '../lib/types';
import { evidenceLocationLabel, projectStatusLabel, providerEvidence } from '../lib/providerCoverage';
import { ProjectStatusBadge } from './ui';

export function ProviderEvidence({ provider, compact = false }: { provider: Provider; compact?: boolean }) {
  const evidence = providerEvidence(provider);
  if (provider.testnetDemo) {
    return <div className="rounded-xl border border-violet-200 bg-violet-50 p-4 text-xs leading-5 text-violet-900">
      <p className="font-bold">Testnet demonstration only — no physical service area</p>
      <p className="mt-1">This platform-owned listing does not sell or deliver electricity. Its receiving wallet is solely for the labelled Stellar Testnet demonstration.</p>
    </div>;
  }
  if (!evidence.length) return <p className="text-xs text-slate-400">No project evidence listed. Request-coverage locations are separate.</p>;
  const visible = compact ? evidence.slice(0, 3) : evidence;
  return <div>
    <div className="space-y-3">{visible.map((item) => <div key={item.id} className="rounded-xl bg-forest-50 p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div><p className="text-sm font-bold text-forest-800">{evidenceLocationLabel(item)}</p>{item.projectName && <p className="mt-0.5 text-xs text-forest-700/70">{item.projectName}</p>}</div>
        <ProjectStatusBadge status={item.projectStatus} />
      </div>
      {item.evidenceNote && !compact && <p className="mt-2 text-xs leading-5 text-slate-600">{item.evidenceNote}</p>}
      {!compact && <div className="mt-2 text-[11px] leading-4 text-slate-400">
        <p>Location precision: {item.locationPrecision}</p>
        {item.evidenceDate && <p>Evidence/publication date: {item.evidenceDate.slice(0, 10)}</p>}
        <p>Source reviewed: {item.checkedAt.slice(0, 10)}</p>
        {item.sourceUrl && <a href={item.sourceUrl} target="_blank" rel="noreferrer" className="mt-1 block break-all font-semibold text-forest-700 underline">Public source ↗</a>}
      </div>}
    </div>)}</div>
    {compact && evidence.length > visible.length && <p className="mt-2 text-xs text-slate-400">+{evidence.length - visible.length} more documented project rows</p>}
    <p className="mt-3 text-[11px] leading-4 text-amber-700">Public project evidence only. It is not current availability, PowerCircle verification, onboarding, a tariff, request coverage, or payment eligibility. A state-level row does not imply state-wide coverage.</p>
    {provider.demo && <p className="mt-2 text-[11px] font-semibold leading-4 text-amber-700">Fictional demonstration evidence — not a real company or regulatory record.</p>}
  </div>;
}

export { projectStatusLabel };
