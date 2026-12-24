import type { ReactNode } from 'react';
import { statusTone } from '../lib/api';

export function Logo({ light = false }: { light?: boolean }) {
  return <span className="inline-flex items-center gap-2.5">
    <span className={`grid h-9 w-9 place-items-center rounded-xl ${light ? 'bg-electric-500 text-forest-900' : 'bg-forest-700 text-electric-400'}`}>
      <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true"><path d="M13 2 4.5 13H11l-1 9 8.5-11H12l1-9Z" strokeLinejoin="round" /></svg>
    </span>
    <span className={`text-xl font-extrabold tracking-tight ${light ? 'text-white' : 'text-forest-800'}`}>Power<span className="text-electric-500">Circle</span></span>
  </span>;
}

export function StatusBadge({ status }: { status: string }) {
  return <span className={`badge ${statusTone(status)}`}>{status}</span>;
}

export function DemoProviderBadge() {
  return <span className="badge bg-amber-100 text-amber-800">Demo Provider</span>;
}

export function TestnetDemoBadge() {
  return <span className="badge bg-violet-100 text-violet-800">PowerCircle Testnet Demo Provider</span>;
}

export function ProjectStatusBadge({ status }: { status?: string }) {
  const label = status === 'ongoing' ? 'Ongoing'
    : status === 'under construction' ? 'Under construction'
    : status === 'regulatory-recorded' ? 'Regulatory-recorded'
      : status ? status.charAt(0).toUpperCase() + status.slice(1) : 'Status not recorded';
  const tone = status === 'operational' ? 'bg-emerald-100 text-emerald-800'
    : status === 'completed' ? 'bg-cyan-100 text-cyan-800'
      : status === 'ongoing' || status === 'under construction' ? 'bg-amber-100 text-amber-800'
        : status === 'planned' ? 'bg-violet-100 text-violet-800' : 'bg-slate-200 text-slate-700';
  return <span className={`badge ${tone}`}>{label}</span>;
}

export function PaymentEligibilityBadge({ eligible, testnetDemo = false }: { eligible?: boolean; testnetDemo?: boolean }) {
  if (testnetDemo && eligible) return <span className="badge bg-violet-100 text-violet-800">Testnet-only payment demonstration</span>;
  return <span className={`badge ${eligible ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-700'}`}>{eligible ? 'Payment preparation eligible' : 'Payments disabled'}</span>;
}

export function NotOnboardedBadge() {
  return <span className="badge bg-slate-200 text-slate-700">Not yet onboarded</span>;
}

export function NotVerifiedBadge() {
  return <span className="badge bg-slate-200 text-slate-700">Not verified by PowerCircle</span>;
}

export function VerificationRecordBadge({ demo }: { demo: boolean }) {
  return <span className={`badge ${demo ? 'bg-amber-100 text-amber-800' : 'bg-slate-100 text-slate-700'}`}>{demo ? 'Demo verification record' : 'Platform review record'}</span>;
}

export function ReviewDemoLabel({ demo }: { demo: boolean }) {
  return <span>{demo ? 'Fictional demo review — not a verified customer review' : 'Consumer review'}</span>;
}

export function Loading({ label = 'Loading…' }: { label?: string }) {
  return <div className="flex min-h-48 items-center justify-center gap-3 text-sm text-slate-500" role="status"><span className="h-5 w-5 animate-spin rounded-full border-2 border-forest-700 border-t-transparent" />{label}</div>;
}
export function EmptyState({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return <div className="card flex min-h-52 flex-col items-center justify-center px-6 py-10 text-center"><div className="mb-4 grid h-12 w-12 place-items-center rounded-2xl bg-forest-50 text-forest-700">◌</div><h3 className="font-bold text-slate-900">{title}</h3>{children && <div className="mt-2 max-w-md text-sm text-slate-500">{children}</div>}{action && <div className="mt-5">{action}</div>}</div>;
}
export function ErrorState({ message, retry }: { message: string; retry?: () => void }) {
  return <div className="rounded-2xl border border-red-200 bg-red-50 p-5 text-sm text-red-800" role="alert"><p className="font-semibold">We couldn’t complete that request</p><p className="mt-1">{message}</p>{retry && <button className="mt-3 font-semibold underline" onClick={retry}>Try again</button>}</div>;
}
export function PageHeader({ eyebrow, title, description, actions }: { eyebrow?: string; title: string; description?: string; actions?: ReactNode }) {
  return <div className="mb-7 flex flex-col justify-between gap-4 sm:flex-row sm:items-end"><div>{eyebrow && <p className="mb-2 text-xs font-bold uppercase tracking-[0.18em] text-electric-600">{eyebrow}</p>}<h1 className="text-3xl font-extrabold tracking-tight text-forest-900 sm:text-4xl">{title}</h1>{description && <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-500">{description}</p>}</div>{actions && <div className="flex min-w-0 flex-wrap gap-2 sm:shrink-0">{actions}</div>}</div>;
}
export function StatCard({ label, value, detail }: { label: string; value: string | number; detail?: string }) {
  return <div className="card p-5"><p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</p><p className="mt-2 text-3xl font-extrabold text-forest-800">{value}</p>{detail && <p className="mt-1 text-xs text-slate-400">{detail}</p>}</div>;
}
export function DemoNotice({ children = 'Demonstration records are labeled individually. Demo verification is not regulatory licensing or independent verification; no electricity delivery is claimed.' }: { children?: ReactNode }) {
  return <div className="mb-6 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs leading-5 text-amber-900"><strong className="font-bold">Demo & verification notice:</strong> {children}</div>;
}
export function Modal({ title, children, onClose }: { title: string; children: ReactNode; onClose: () => void }) {
  return <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4" role="dialog" aria-modal="true" aria-label={title} onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><div className="max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-4 shadow-2xl sm:p-6"><div className="mb-5 flex items-center justify-between"><h2 className="text-xl font-bold text-forest-900">{title}</h2><button className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700" onClick={onClose} aria-label="Close">✕</button></div>{children}</div></div>;
}
