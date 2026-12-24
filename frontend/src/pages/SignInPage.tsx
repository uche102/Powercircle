import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Layout } from '../components/Layout';
import { ErrorState } from '../components/ui';
import { useAuth } from '../lib/auth';
import { api } from '../lib/api';
import type { Role } from '../lib/types';

export default function SignInPage() {
  const { login, demoLogin } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [demoMode, setDemoMode] = useState(false);
  useEffect(() => {
    let active = true;
    void api<{ mode: string }>('/health').then((health) => {
      if (active) setDemoMode(health.mode === 'demo');
    }).catch(() => { if (active) setDemoMode(false); });
    return () => { active = false; };
  }, []);
  const destination = (role: Role) => role === 'admin' ? '/admin' : role === 'provider' ? '/provider' : '/dashboard';
  const submit = async (event: React.FormEvent) => {
    event.preventDefault(); setBusy(true); setError('');
    try { const user = await login(email, password); navigate(destination(user.role)); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Sign in failed.'); }
    finally { setBusy(false); }
  };
  const demo = async (role: Role) => {
    setBusy(true); setError('');
    try { const user = await demoLogin(role); navigate(destination(user.role)); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Demo sign in failed.'); }
    finally { setBusy(false); }
  };
  return <Layout><div className="mx-auto grid max-w-6xl gap-10 px-4 py-12 sm:px-6 lg:grid-cols-2 lg:items-center lg:px-8"><div><p className="text-xs font-bold uppercase tracking-[0.18em] text-electric-600">Welcome back</p><h1 className="mt-3 text-4xl font-extrabold tracking-tight text-forest-900">Your energy circle,<br />all in one place.</h1><p className="mt-5 max-w-md text-sm leading-7 text-slate-500">Sign in to discover providers, manage connection requests, track subscriptions and review marketplace activity.</p>{demoMode && <div className="mt-8 rounded-2xl border border-amber-200 bg-amber-50 p-5"><p className="text-sm font-bold text-amber-900">Explore without a real account</p><p className="mt-1 text-xs leading-5 text-amber-800">Use a clearly labelled demonstration identity for consumer, provider or administrator workflows. No real wallet or provider credentials are used.</p><div className="mt-4 grid gap-2 sm:grid-cols-3">{(['consumer', 'provider', 'admin'] as Role[]).map((role) => <button key={role} disabled={busy} className="btn-ghost !border-amber-300 !bg-white !px-3 !py-2 capitalize" onClick={() => demo(role)}>{role} demo</button>)}</div></div>}</div><div className="card p-6 sm:p-8"><h2 className="text-2xl font-bold text-forest-900">Sign in</h2><p className="mt-1 text-sm text-slate-500">Use your registered email and password.</p>{error && <div className="mt-5"><ErrorState message={error} /></div>}<form className="mt-6 space-y-5" onSubmit={submit}><div><label className="label" htmlFor="email">Email address</label><input id="email" type="email" required className="input" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" /></div><div><label className="label" htmlFor="password">Password</label><input id="password" type="password" required className="input" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Your password" /></div><button className="btn-primary w-full !py-3" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button></form><p className="mt-6 text-center text-sm text-slate-500">New to PowerCircle? <Link to="/register" className="font-bold text-forest-700">Create an account</Link></p><p className="mt-3 text-center text-xs text-slate-400"><Link to="/admin/setup" className="underline">Initial administrator setup</Link> — requires a one-time admin token.</p><p className="mt-2 text-center text-xs text-slate-400"><Link to="/provider-owner/setup" className="underline">Shared provider-owner setup</Link> — uses a separate one-time token.</p></div></div></Layout>;
}
