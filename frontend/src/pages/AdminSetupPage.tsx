import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Layout } from '../components/Layout';
import { ErrorState } from '../components/ui';
import { api, ApiError, json } from '../lib/api';

export default function AdminSetupPage() {
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [setupToken, setSetupToken] = useState('');
  const [error, setError] = useState('');
  const [createdEmail, setCreatedEmail] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true); setError(''); setCreatedEmail('');
    try {
      const result = await api<{ user: { email: string } }>('/auth/admin/setup', json({ name, password, setupToken }));
      setCreatedEmail(result.user.email);
      setPassword(''); setSetupToken('');
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : 'Initial administrator setup failed.';
      const referenceId = reason instanceof ApiError ? reason.referenceId : undefined;
      setError(referenceId ? `${message} Reference ID: ${referenceId}` : message);
    } finally { setBusy(false); }
  };

  return <Layout><div className="mx-auto max-w-xl px-4 py-12"><div className="card p-6 sm:p-8">
    <p className="text-xs font-bold uppercase tracking-widest text-electric-600">One-time administrator bootstrap</p>
    <h1 className="mt-2 text-3xl font-extrabold text-forest-900">Create the first admin login</h1>
    <p className="mt-3 text-sm leading-6 text-slate-500">This setup is available only while the deployment has no administrator. The account email is set by the server. Enter the one-time <code>ADMIN_SETUP_TOKEN</code> supplied by the deployment administrator; this is not your password or the separate provider-owner setup token.</p>
    {error && <div className="mt-5"><ErrorState message={error} /></div>}
    {createdEmail ? <div className="mt-5 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900" role="status">
      <p className="font-bold">Administrator account created</p>
      <p className="mt-1">Sign in as <strong>{createdEmail}</strong> with the password you chose.</p>
      <Link to="/signin" className="btn-primary mt-4 inline-flex">Go to sign in</Link>
    </div> : <form onSubmit={submit} className="mt-6 space-y-5">
      <div><label htmlFor="admin-setup-name" className="label">Account name</label><input id="admin-setup-name" className="input" minLength={2} maxLength={120} autoComplete="name" required value={name} onChange={(event) => setName(event.target.value)} /></div>
      <div><label htmlFor="admin-setup-password" className="label">Choose a new password</label><input id="admin-setup-password" type="password" className="input" minLength={12} maxLength={200} autoComplete="new-password" required value={password} onChange={(event) => setPassword(event.target.value)} /><p className="mt-1 text-xs text-slate-400">At least 12 characters. The server stores only a password hash.</p></div>
      <div><label htmlFor="admin-setup-token" className="label">One-time admin setup token</label><input id="admin-setup-token" type="password" className="input" minLength={32} maxLength={512} autoComplete="off" required value={setupToken} onChange={(event) => setSetupToken(event.target.value)} /></div>
      <button className="btn-primary w-full" disabled={busy || setupToken.length < 32}>{busy ? 'Creating admin…' : 'Create first administrator'}</button>
    </form>}
    <p className="mt-6 text-center text-sm text-slate-500"><Link to="/signin" className="font-bold text-forest-700">Back to sign in</Link></p>
  </div></div></Layout>;
}
