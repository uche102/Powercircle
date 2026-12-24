import { useEffect, useState, type ReactNode } from 'react';
import { NavLink } from 'react-router-dom';
import { api, PROVIDER_LISTING_KEY } from '../lib/api';
import { useAuth } from '../lib/auth';
import type { Provider } from '../lib/types';
import { Layout } from './Layout';

const navigation = {
  consumer: [
    { to: '/dashboard', label: 'Overview' }, { to: '/marketplace', label: 'Discover providers' },
    { to: '/requests', label: 'My requests' }, { to: '/subscriptions', label: 'My subscriptions' },
    { to: '/payments', label: 'Payments' }, { to: '/settings', label: 'Account settings' },
  ],
  provider: [
    { to: '/provider', label: 'Overview' }, { to: '/provider/profile', label: 'Profile & verification' },
    { to: '/provider/services', label: 'Services & pricing' }, { to: '/provider/requests', label: 'Customer requests' },
    { to: '/provider/subscriptions', label: 'Customer subscriptions' }, { to: '/provider/payments', label: 'Transactions' },
  ],
} as const;

export function DashboardShell({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [listings, setListings] = useState<Provider[]>([]);
  const [selectedListing, setSelectedListing] = useState(() => localStorage.getItem(PROVIDER_LISTING_KEY) ?? '');
  useEffect(() => {
    if (user?.role !== 'provider') return;
    api<{ providers: Provider[] }>('/provider/listings').then(({ providers }) => {
      setListings(providers);
      const saved = localStorage.getItem(PROVIDER_LISTING_KEY);
      const selected = providers.some((item) => item.id === saved) ? saved! : providers[0]?.id ?? '';
      if (selected) {
        localStorage.setItem(PROVIDER_LISTING_KEY, selected); setSelectedListing(selected);
        if (saved !== selected) window.location.reload();
      }
    }).catch(() => undefined);
  }, [user?.id, user?.role]);
  if (!user) return null;
  const links = user.role === 'consumer' ? navigation.consumer : user.role === 'provider' ? navigation.provider : [];
  const chooseListing = (id: string) => { localStorage.setItem(PROVIDER_LISTING_KEY, id); setSelectedListing(id); window.location.reload(); };
  return <Layout><div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8"><div className="grid gap-7 lg:grid-cols-[220px_1fr]">
    <aside><div className="card p-4 lg:sticky lg:top-24"><div className="mb-4 border-b border-slate-100 pb-4"><p className="text-xs font-bold uppercase tracking-widest text-electric-600">{user.role} workspace</p><p className="mt-1 truncate text-sm font-bold text-forest-900">{user.name}</p><p className="mt-1 truncate text-xs text-slate-400">{user.email}</p>{user.role === 'provider' && listings.length > 1 && <div className="mt-4"><label htmlFor="provider-listing-select" className="label">Manage listing</label><select id="provider-listing-select" className="input" value={selectedListing} onChange={(event) => chooseListing(event.target.value)}>{listings.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></div>}</div><nav className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:hidden" aria-label={`${user.role} dashboard`}>{links.map((link) => <NavLink key={link.to} to={link.to} end={link.to === '/dashboard' || link.to === '/provider'} className={({ isActive }) => `flex min-h-11 items-center justify-center rounded-xl px-2 py-2 text-center text-xs font-semibold ${isActive ? 'bg-forest-700 text-white' : 'bg-slate-50 text-slate-600 hover:bg-forest-50 hover:text-forest-700'}`}>{link.label}</NavLink>)}</nav><nav className="hidden gap-1 lg:flex lg:flex-col" aria-label={`${user.role} dashboard`}>{links.map((link) => <NavLink key={link.to} to={link.to} end={link.to === '/dashboard' || link.to === '/provider'} className={({ isActive }) => `whitespace-nowrap rounded-xl px-3 py-2.5 text-sm font-semibold lg:w-full ${isActive ? 'bg-forest-700 text-white' : 'text-slate-500 hover:bg-forest-50 hover:text-forest-700'}`}>{link.label}</NavLink>)}</nav><div className="mt-5 hidden rounded-xl bg-forest-50 p-3 text-[11px] leading-5 text-forest-700 lg:block">Marketplace access is separate from electricity supply. Verify provider documents and regulatory claims independently.</div></div></aside>
    <section className="min-w-0">{children}</section>
  </div></div></Layout>;
}
