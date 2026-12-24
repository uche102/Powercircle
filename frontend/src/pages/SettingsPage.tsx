import { useState, type FormEvent } from 'react';
import { Navigate } from 'react-router-dom';
import { DashboardShell } from '../components/DashboardShell';
import { LocationPicker } from '../components/LocationPicker';
import { ErrorState, PageHeader } from '../components/ui';
import { ComplaintSupportContact } from '../components/ComplaintSupportContact';
import { useAuth } from '../lib/auth';
import { api, patch } from '../lib/api';
import type { User } from '../lib/types';

export default function SettingsPage() {
  const { user, setUser } = useAuth();
  const [state, setState] = useState(user?.state || '');
  const [city, setCity] = useState(user?.city || '');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  if (!user) return <Navigate to="/signin" replace />;
  if (user.role !== 'consumer') return <Navigate to={user.role === 'provider' ? '/provider' : '/signin'} replace />;

  const saveLocation = async (event: FormEvent) => {
    event.preventDefault();
    setMessage('');
    setError('');
    try {
      const result = await api<{ user: User }>('/account/location', patch({ state, city }));
      setUser(result.user);
      setMessage('Saved location updated. Discovery will use the new state and city.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Location could not be saved.');
    }
  };

  return <DashboardShell>
    <PageHeader eyebrow="Account settings" title="Your account & location" description="Your location controls location-aware discovery. For complaint follow-up, contact PowerCircle support directly." />
    {message && <p className="mb-5 rounded-xl bg-emerald-50 p-4 text-sm text-emerald-800" role="status">{message}</p>}
    {error && <div className="mb-5"><ErrorState message={error} /></div>}
    <div className="grid gap-6 lg:grid-cols-2">
      <section className="card p-6">
        <h2 className="text-lg font-bold text-forest-900">Profile</h2>
        <dl className="mt-4 space-y-3 text-sm">
          <div><dt className="text-xs text-slate-400">Name</dt><dd className="mt-1 font-semibold text-slate-700">{user.name}</dd></div>
          <div><dt className="text-xs text-slate-400">Email</dt><dd className="mt-1 font-semibold text-slate-700">{user.email}</dd></div>
          <div><dt className="text-xs text-slate-400">Role</dt><dd className="mt-1 capitalize text-slate-700">{user.role}</dd></div>
        </dl>
        <form className="mt-6 space-y-4 border-t border-slate-100 pt-5" onSubmit={saveLocation}>
          <LocationPicker state={state} city={city} onChange={(nextState, nextCity) => { setState(nextState); setCity(nextCity); }} label="Discovery location" />
          <button className="btn-primary" disabled={!state || !city}>Save location</button>
        </form>
      </section>
      <section className="card p-6">
        <h2 className="text-lg font-bold text-forest-900">Need help or want to report a concern?</h2>
        <p className="mt-2 text-sm leading-6 text-slate-500">Contact PowerCircle through the support email below. Reports are handled through support, not through an in-app admin review queue. Do not include passwords, wallet secrets or recovery phrases.</p>
        <ComplaintSupportContact />
      </section>
    </div>
  </DashboardShell>;
}
