import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Layout } from '../components/Layout';
import { ErrorState } from '../components/ui';
import { useAuth } from '../lib/auth';

export default function ProviderOwnerSetupPage() {
  const { setupProviderOwner } = useAuth();
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [setupToken, setSetupToken] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault(); setBusy(true); setError('');
    try { await setupProviderOwner({ name, password, setupToken }); navigate('/provider'); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Initial account setup failed.'); }
    finally { setBusy(false); }
  };
  return <Layout><div className="mx-auto max-w-xl px-4 py-12"><div className="card p-6 sm:p-8"><p className="text-xs font-bold uppercase tracking-widest text-electric-600">Shared provider account</p><h1 className="mt-2 text-3xl font-extrabold text-forest-900">Set up the owner login</h1><p className="mt-3 text-sm leading-6 text-slate-500">This one-time setup claims <strong>nwakoruche192@gmail.com</strong> as the owner of the six separate marketplace listings. The setup token must be supplied out-of-band by the PowerCircle deployment administrator; it is not a password.</p>{error && <div className="mt-5"><ErrorState message={error} /></div>}<form onSubmit={submit} className="mt-6 space-y-5"><div><label htmlFor="owner-name" className="label">Account name</label><input id="owner-name" className="input" minLength={2} maxLength={120} required value={name} onChange={(event) => setName(event.target.value)} /></div><div><label htmlFor="owner-password" className="label">Choose a new password</label><input id="owner-password" type="password" className="input" minLength={12} maxLength={200} autoComplete="new-password" required value={password} onChange={(event) => setPassword(event.target.value)} /><p className="mt-1 text-xs text-slate-400">At least 12 characters. It is hashed by the server and never included in source or setup-token storage.</p></div><div><label htmlFor="owner-setup-token" className="label">One-time setup token</label><input id="owner-setup-token" type="password" className="input" minLength={32} maxLength={512} autoComplete="off" required value={setupToken} onChange={(event) => setSetupToken(event.target.value)} /></div><button className="btn-primary w-full" disabled={busy || setupToken.length < 32}>{busy ? 'Setting up…' : 'Create shared provider-owner login'}</button></form><p className="mt-6 text-center text-sm text-slate-500">Already set up? <Link to="/signin" className="font-bold text-forest-700">Sign in</Link></p><p className="mt-3 text-center text-xs text-slate-500">Creating the first PowerCircle administrator instead? <Link to="/admin/setup" className="font-bold text-forest-700 underline">Use admin setup</Link>. The admin token is separate from this provider-owner token.</p></div></div></Layout>;
}
