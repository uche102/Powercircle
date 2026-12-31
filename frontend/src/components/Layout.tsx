import { useState, type ReactNode } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { Logo } from './ui';
import { WalletConnectButton } from './WalletConnectButton';
import { ComplaintSupportContact } from './ComplaintSupportContact';
import { useThemeMode } from '../lib/useThemeMode';
import { ElectricitySparks } from './ElectricitySparks';

function ThemeToggle({ darkMode, onToggle, className = '' }: { darkMode: boolean; onToggle: () => void; className?: string }) {
  return <button type="button" className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 ${className}`} onClick={onToggle} aria-pressed={darkMode} aria-label={`Switch to ${darkMode ? 'light' : 'dark'} mode`}>
    {darkMode ? <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42"/></svg> : <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M20.2 15.3A8.8 8.8 0 0 1 8.7 3.8 8.8 8.8 0 1 0 20.2 15.3Z"/></svg>}
    <span>{darkMode ? 'Light mode' : 'Dark mode'}</span>
  </button>;
}

const publicLinks = [{ to: '/energy-planner', label: 'Energy planner' }, { to: '/marketplace', label: 'Marketplace' }, { to: '/about', label: 'About' }];

export function Layout({ children }: { children: ReactNode }) {
  const { user, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const { darkMode, toggleDarkMode } = useThemeMode();
  const navigate = useNavigate();
  const dashboard = user?.role === 'provider' ? '/provider' : user?.role === 'consumer' ? '/dashboard' : '/signin';
  return <div className="flex min-h-screen flex-col">
    <header className="sticky top-0 z-40 border-b border-slate-200/80 bg-white/95 backdrop-blur">
      <div className="mx-auto flex min-h-16 max-w-7xl items-center justify-between gap-3 px-4 py-3 sm:px-6 lg:px-8">
        <Link to="/" aria-label="PowerCircle home"><Logo /></Link>
        <nav className="hidden items-center gap-7 lg:flex" aria-label="Main navigation">
          {publicLinks.map((link) => <NavLink key={link.to} to={link.to} className={({ isActive }) => `text-sm font-semibold ${isActive ? 'text-forest-700' : 'text-slate-500 hover:text-forest-700'}`}>{link.label}</NavLink>)}
          {user && <NavLink to={dashboard} className={({ isActive }) => `text-sm font-semibold ${isActive ? 'text-forest-700' : 'text-slate-500 hover:text-forest-700'}`}>Dashboard</NavLink>}
        </nav>
        <div className="hidden items-center gap-3 lg:flex">
          <ThemeToggle darkMode={darkMode} onToggle={toggleDarkMode} />
          {user?.role === 'consumer' && <WalletConnectButton />}
          {user ? <><span className="max-w-40 truncate text-xs font-medium text-slate-500">{user.name}</span><button className="btn-ghost !px-4 !py-2" onClick={() => { logout(); navigate('/'); }}>Sign out</button></> : <><Link className="text-sm font-semibold text-slate-600 hover:text-forest-700" to="/signin">Sign in</Link><Link className="btn-primary !px-4 !py-2" to="/register">Get started</Link></>}
        </div>
        <button type="button" className="grid h-11 w-11 shrink-0 place-items-center rounded-lg text-slate-600 hover:bg-slate-100 lg:hidden" onClick={() => setOpen(!open)} aria-label="Toggle navigation" aria-controls="mobile-navigation" aria-expanded={open}><svg className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path d={open ? 'M6 6l12 12M18 6 6 18' : 'M4 7h16M4 12h16M4 17h16'} /></svg></button>
      </div>
      {open && <div id="mobile-navigation" className="border-t border-slate-200 bg-white px-4 py-4 lg:hidden"><nav className="flex flex-col gap-1">{publicLinks.map((link) => <Link key={link.to} to={link.to} onClick={() => setOpen(false)} className="rounded-lg px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50">{link.label}</Link>)}{user && <Link to={dashboard} onClick={() => setOpen(false)} className="rounded-lg px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50">Dashboard</Link>}<ThemeToggle darkMode={darkMode} onToggle={toggleDarkMode} className="mt-2 w-full justify-start" />{user?.role === 'consumer' && <div className="mt-2"><WalletConnectButton showAddress /></div>}{user ? <button className="mt-2 rounded-lg px-3 py-2 text-left text-sm font-semibold text-red-600" onClick={() => { logout(); setOpen(false); navigate('/'); }}>Sign out</button> : <div className="mt-3 flex gap-2"><Link className="btn-ghost flex-1" to="/signin" onClick={() => setOpen(false)}>Sign in</Link><Link className="btn-primary flex-1" to="/register" onClick={() => setOpen(false)}>Get started</Link></div>}</nav></div>}
    </header>
    <main className="flex-1">{children}</main>
    <ElectricitySparks />
    <footer className="mt-16 bg-forest-900 text-white"><div className="mx-auto grid max-w-7xl gap-8 px-4 py-10 sm:px-6 md:grid-cols-2 lg:grid-cols-4 lg:px-8"><div><Logo light /><p className="mt-4 max-w-sm text-sm leading-6 text-emerald-100/70">Making alternative electricity easier to discover, compare, request and pay for in Nigeria.</p></div><div><p className="text-xs font-bold uppercase tracking-widest text-electric-400">Explore</p><div className="mt-3 flex flex-col gap-2 text-sm text-emerald-50/80"><Link to="/energy-planner">Household energy planner</Link><Link to="/marketplace">Electricity marketplace</Link><Link to="/about">About PowerCircle</Link><Link to="/register">Join the marketplace</Link></div></div><div><p className="text-xs font-bold uppercase tracking-widest text-electric-400">Complaints & support</p><ComplaintSupportContact footer /></div><div><p className="text-xs font-bold uppercase tracking-widest text-electric-400">Important</p><p className="mt-3 text-xs leading-5 text-emerald-50/60">PowerCircle is a marketplace, not an electricity distribution company. Providers are responsible for supply, metering and connections. Platform or demo verification is not regulatory licensing or independent verification.</p></div></div><div className="border-t border-white/10"><div className="mx-auto max-w-7xl px-4 py-4 text-xs text-emerald-50/50 sm:px-6 lg:px-8">© 2026 PowerCircle · Demonstration MVP · Stellar Testnet</div></div></footer>
  </div>;
}
