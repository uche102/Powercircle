import { useEffect, useState, type FormEvent } from 'react';
import { api, formatDateTime, patch } from '../lib/api';
import type { Provider } from '../lib/types';

/** Authorized public-key management; never a consumer destination picker. */
export function ProviderWalletForm({ provider, admin = false, onUpdated }: {
  provider: Provider;
  admin?: boolean;
  onUpdated?: (provider: Provider) => void;
}) {
  const [key, setKey] = useState(provider.stellarPublicKey ?? '');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  useEffect(() => { setKey(provider.stellarPublicKey ?? ''); }, [provider.stellarPublicKey]);

  const save = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true); setError(''); setMessage('');
    try {
      const result = await api<{ provider: Provider }>(admin ? `/admin/providers/${provider.id}/wallet` : '/provider/me/wallet', patch({
        stellarPublicKey: key.trim() || '', stellarNetwork: 'testnet',
      }));
      onUpdated?.(result.provider);
      setMessage(result.provider.stellarPublicKey
        ? 'Testnet public-key format and network were recorded. This is not independent proof of wallet ownership.'
        : 'The provider receiving wallet was unregistered; chain payments are disabled.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'The receiving wallet could not be updated.');
    } finally { setSaving(false); }
  };

  return <section className="card p-6" aria-label="Provider receiving wallet management">
    <h2 className="text-lg font-bold text-forest-900">Stellar Testnet receiving wallet</h2>
    <p className="mt-1 text-xs leading-5 text-slate-500">Public address only. Never enter a secret key or recovery phrase. This authorized update records Testnet format/network validation; it does not independently verify ownership.</p>
    <form onSubmit={save} className="mt-4">
      <label className="label" htmlFor={`${admin ? 'admin' : 'provider'}-wallet-${provider.id}`}>Provider receiving public address</label>
      <input id={`${admin ? 'admin' : 'provider'}-wallet-${provider.id}`} className="input mt-1 font-mono" value={key} onChange={(event) => setKey(event.target.value)} placeholder="G… public address; leave blank to unregister" />
      <button className="btn-primary mt-3" disabled={saving}>{saving ? 'Saving…' : key.trim() ? 'Register & validate Testnet wallet' : 'Unregister receiving wallet'}</button>
    </form>
    <div className="mt-3 text-xs leading-5">
      <p className={provider.stellarWalletVerified ? 'text-emerald-700' : 'text-amber-700'}>{provider.stellarWalletVerified ? `Testnet validation recorded ${provider.stellarWalletCheckedAt ? formatDateTime(provider.stellarWalletCheckedAt) : ''}.` : 'Wallet not authorized for chain payments.'}</p>
      {provider.stellarPublicKey && <p className="mt-1 break-all font-mono text-slate-500">{provider.stellarPublicKey}</p>}
    </div>
    {message && <p className="mt-3 rounded-lg bg-emerald-50 p-3 text-xs leading-5 text-emerald-800" role="status">{message}</p>}
    {error && <p className="mt-3 rounded-lg bg-red-50 p-3 text-xs leading-5 text-red-700" role="alert">{error}</p>}
  </section>;
}
