import { useEffect, useState, type FormEvent } from 'react';
import { ApiError, api, formatDateTime, patch } from '../lib/api';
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
    const requestedKey = key.trim();
    setSaving(true); setError(''); setMessage('');
    const reasonText = (reason: unknown) => {
      if (reason instanceof ApiError) {
        const status = reason.status ? ` (HTTP ${reason.status})` : '';
        const reference = reason.referenceId ? ` Reference ID: ${reason.referenceId}.` : '';
        return `${reason.message}${status}.${reference}`;
      }
      return reason instanceof Error ? reason.message : 'The server returned an unexpected error.';
    };
    try {
      const result = await api<{ provider: Provider }>(admin ? `/admin/providers/${provider.id}/wallet` : '/provider/me/wallet', patch({
        stellarPublicKey: requestedKey, stellarNetwork: 'testnet',
      }));
      onUpdated?.({ ...provider, ...result.provider });
      setKey(result.provider.stellarPublicKey ?? '');
      setMessage(result.provider.stellarPublicKey
        ? 'Wallet address saved. Testnet public-key format was checked; wallet ownership is not independently verified.'
        : 'Wallet address removed. Chain transfers will use the disclosed shared demo recipient where applicable.');
    } catch (reason) {
      // A server can fail while building the response after the database write
      // has committed. Re-read the provider before telling the user it failed.
      try {
        const current = admin
          ? (await api<{ provider: Provider }>(`/providers/${provider.id}`)).provider
          : (await api<{ provider: Provider }>('/provider/me')).provider;
        onUpdated?.({ ...provider, ...current });
        setKey(current.stellarPublicKey ?? '');
        if ((current.stellarPublicKey ?? '').trim() === requestedKey) {
          setMessage(requestedKey
            ? 'Wallet address is saved. The server response was interrupted, but the saved address was confirmed. Testnet format was checked; ownership is not independently verified.'
            : 'Wallet address is not registered. The saved state was confirmed after reloading.');
        } else {
          setError(`Wallet address was not saved${requestedKey ? '' : ' removed'}: ${reasonText(reason)}`);
        }
      } catch (confirmationError) {
        setError(`Could not confirm whether the wallet address was saved. ${reasonText(reason)} Reload the provider profile to check before retrying. ${confirmationError instanceof ApiError && confirmationError.referenceId ? `Confirmation reference ID: ${confirmationError.referenceId}.` : ''}`);
      }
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
      {provider.stellarPublicKey && provider.stellarWalletVerified && provider.stellarNetwork === 'testnet'
        ? <p className="text-emerald-700">Testnet wallet address is registered{provider.stellarWalletCheckedAt ? ` · validated ${formatDateTime(provider.stellarWalletCheckedAt)}` : ''}. Ownership is not independently verified.</p>
        : provider.stellarPublicKey
          ? <p className="text-amber-700">An address is saved, but it is not authorized for Testnet transfers. Check the address and try registering it again.</p>
          : <p className="text-amber-700">No provider receiving wallet is registered. Add a Testnet public address to receive provider-directed transfers; otherwise the shared demo recipient may be used.</p>}
      {provider.stellarPublicKey && <p className="mt-1 break-all font-mono text-slate-500">{provider.stellarPublicKey}</p>}
    </div>
    {message && <p className="mt-3 rounded-lg bg-emerald-50 p-3 text-xs leading-5 text-emerald-800" role="status">{message}</p>}
    {error && <p className="mt-3 rounded-lg bg-red-50 p-3 text-xs leading-5 text-red-700" role="alert">{error}</p>}
  </section>;
}
