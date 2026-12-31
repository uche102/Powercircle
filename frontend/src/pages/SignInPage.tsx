import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ErrorState } from '../components/ui';
import { useAuth } from '../lib/auth';

export default function SignInPage() {
  const { login, logout } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const user = await login(email, password);
      if (user.role !== 'admin') {
        logout();
        throw new Error('This account is not authorized for internal review.');
      }
      navigate('/internal/review');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Sign in failed.');
    } finally {
      setBusy(false);
    }
  };

  return <main className="min-h-screen bg-slate-50 px-4 py-10 sm:px-6">
    <div className="mx-auto max-w-5xl">
      <header className="mb-10 flex items-center justify-between"><div><p className="text-xs font-bold uppercase tracking-[0.18em] text-electric-700">PowerCircle · Internal</p><h1 className="mt-2 text-3xl font-extrabold text-forest-900">Verification review access</h1></div><Link to="/" className="text-sm font-semibold text-forest-700 underline">Public website</Link></header>
      <div className="grid gap-10 lg:grid-cols-2 lg:items-center">
        <section><h2 className="text-2xl font-bold text-forest-900">Provider document review</h2><p className="mt-3 text-sm leading-7 text-slate-600">This restricted area is for authorized PowerCircle reviewers. Provider files are confidential and should only be accessed for marketplace verification.</p><p className="mt-3 text-xs leading-5 text-slate-500">Reviewer accounts are provisioned separately by an authorized database operator. There is no public admin signup.</p></section>
        <section className="card p-6 sm:p-8"><h2 className="text-2xl font-bold text-forest-900">Reviewer sign in</h2><p className="mt-1 text-sm text-slate-500">Authorized PowerCircle reviewers only.</p>
          {error && <div className="mt-5"><ErrorState message={error} /></div>}
          <form className="mt-6 space-y-5" onSubmit={submit}>
            <div><label className="label" htmlFor="email">Email address</label><input id="email" type="email" required autoComplete="username" className="input" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" /></div>
            <div><label className="label" htmlFor="password">Password</label><input id="password" type="password" required autoComplete="current-password" className="input" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Your password" /></div>
            <button className="btn-primary w-full !py-3" disabled={busy}>{busy ? 'Signing in…' : 'Sign in to review'}</button>
          </form>
        </section>
      </div>
    </div>
  </main>;
}
