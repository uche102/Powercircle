import { useEffect, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Layout } from '../components/Layout';
import { ErrorState } from '../components/ui';
import { useAuth } from '../lib/auth';
import { api } from '../lib/api';
import type { Role } from '../lib/types';

export default function SignInPage() {
  const { login, demoLogin, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const internal = location.pathname === '/internal/signin';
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
  const submit = async (event: FormEvent) => {
    event.preventDefault(); setBusy(true); setError('');
    try {
      const user = await login(email, password);
      if (internal) {
        if (user.role !== 'admin') { logout(); throw new Error('This account is not authorized for internal review.'); }
        navigate('/internal/review');
      } else {
        if (user.role === 'admin') { logout(); throw new Error('Authorized reviewers must use the internal review sign-in.'); }
        navigate(user.role === 'provider' ? '/provider' : '/dashboard');
      }
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Sign in failed.'); }
    finally { setBusy(false); }
  };
  const demo = async (role: Role) => {
    setBusy(true); setError('');
    try {
      const user = await demoLogin(role);
      navigate(user.role === 'provider' ? '/provider' : '/dashboard');
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Demo sign in failed.'); }
    finally { setBusy(false); }
  };

  const form = <section className="card p-6 sm:p-8">
    <h2 className="text-2xl font-bold text-forest-900">{internal ? 'Reviewer sign in' : 'Sign in'}</h2>
    <p className="mt-1 text-sm text-slate-500">{internal ? 'Authorized PowerCircle reviewers only. Access is granted by a database operator; there is no public reviewer signup.' : 'Use your registered email and password.'}</p>
    {error && <div className="mt-5"><ErrorState message={error} /></div>}
    <form className="mt-6 space-y-5" onSubmit={submit}>
      <div><label className="label" htmlFor="email">Email address</label><input id="email" type="email" required autoComplete="username" className="input" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" /></div>
      <div><label className="label" htmlFor="password">Password</label><input id="password" type="password" required autoComplete="current-password" className="input" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Your password" /></div>
      <button className="btn-primary w-full !py-3" disabled={busy}>{busy ? 'Signing in…' : internal ? 'Sign in to review' : 'Sign in'}</button>
    </form>
    {!internal && <><p className="mt-6 text-center text-sm text-slate-500">New to PowerCircle? <Link to="/register" className="font-bold text-forest-700">Create an account</Link></p><p className="mt-2 text-center text-xs text-slate-400"><Link to="/provider-owner/setup" className="underline">Shared provider-owner setup</Link> — uses a separate one-time token.</p></>}
  </section>;

  if (internal) return <main className="min-h-screen bg-slate-50 px-4 py-10 sm:px-6">
    <div className="mx-auto max-w-5xl">
      <header className="mb-10 flex items-center justify-between"><div><p className="text-xs font-bold uppercase tracking-[0.18em] text-electric-700">PowerCircle · Internal</p><h1 className="mt-2 text-3xl font-extrabold text-forest-900">Verification review access</h1></div><Link to="/" className="text-sm font-semibold text-forest-700 underline">Public website</Link></header>
      <div className="grid gap-10 lg:grid-cols-2 lg:items-center"><section><h2 className="text-2xl font-bold text-forest-900">Provider document review</h2><p className="mt-3 text-sm leading-7 text-slate-600">This restricted area is for authorized PowerCircle reviewers. Provider files are confidential and should only be accessed for marketplace verification.</p><p className="mt-3 text-xs leading-5 text-slate-500">No public admin signup or first-reviewer setup is available. Reviewer roles are provisioned separately by an authorized database operator.</p></section>{form}</div>
    </div>
  </main>;

  return <Layout><div className="mx-auto grid max-w-6xl gap-10 px-4 py-12 sm:px-6 lg:grid-cols-2 lg:items-center lg:px-8"><div><p className="text-xs font-bold uppercase tracking-[0.18em] text-electric-600">Welcome back</p><h1 className="mt-3 text-4xl font-extrabold tracking-tight text-forest-900">Your energy circle,<br />all in one place.</h1><p className="mt-5 max-w-md text-sm leading-7 text-slate-500">Sign in to discover providers, manage connection requests, track subscriptions and review marketplace activity.</p>{demoMode && <div className="mt-8 rounded-2xl border border-amber-200 bg-amber-50 p-5"><p className="text-sm font-bold text-amber-900">Explore without a real account</p><p className="mt-1 text-xs leading-5 text-amber-800">Use a clearly labelled demonstration identity for consumer or provider workflows. No real wallet or provider credentials are used.</p><div className="mt-4 grid gap-2 sm:grid-cols-2">{(['consumer', 'provider'] as Role[]).map((role) => <button key={role} disabled={busy} className="btn-ghost !border-amber-300 !bg-white !px-3 !py-2 capitalize" onClick={() => demo(role)}>{role} demo</button>)}</div></div>}</div>{form}</div></Layout>;
}
