import { useState } from 'react';
import FreighterApi from '@stellar/freighter-api';
import { api, json, type ApiError } from '../lib/api';
import type { ConnectionRequest, Payment } from '../lib/types';

const TESTNET_PASSPHRASE = 'Test SDF Network ; September 2015';

interface Prepared {
  paymentId: string; unsignedXdr: string; networkPassphrase: string; payment: Payment;
}

export function PaymentPanel({ request, onRefresh }: { request: ConnectionRequest; onRefresh: () => void }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [xlmAmount, setXlmAmount] = useState('1');
  const [prepared, setPrepared] = useState<Prepared | null>(null);
  const [explorerUrl, setExplorerUrl] = useState('');
  if (!['Accepted', 'Active'].includes(request.status)) return <div className="mt-4 rounded-xl bg-slate-50 p-3 text-xs leading-5 text-slate-500">Payment becomes available after the provider accepts the request. Acceptance alone does not confirm a physical connection.</div>;
  const demoPayment = async () => {
    setBusy(true); setError(''); setMessage(''); setExplorerUrl('');
    try { const result = await api<{ payment: Payment }>('/payments/demo', json({ requestId: request.id })); setMessage(`Demo record ${result.payment.id} created. No blockchain transaction or verified payment was made.`); onRefresh(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Demo record failed.'); }
    finally { setBusy(false); }
  };
  const stellarPayment = async () => {
    setBusy(true); setError(''); setMessage(''); setExplorerUrl('');
    let prepareAttempted = false;
    let prepareSucceeded = false;
    let submitAttempted = false;
    try {
      let addressResult = await FreighterApi.getAddress();
      if (addressResult.error || !addressResult.address) addressResult = await FreighterApi.requestAccess();
      if (addressResult.error || !addressResult.address) throw new Error('Connect Freighter and allow account access to continue.');
      const source = addressResult.address;
      const network = await FreighterApi.getNetworkDetails();
      if (network.error) throw new Error('Could not read the Freighter network. Switch Freighter to Testnet and try again.');
      if (network.networkPassphrase !== TESTNET_PASSPHRASE) throw new Error('Freighter is not on Stellar Testnet. Switch networks before signing.');
      if (!/^\d+(\.\d{1,7})?$/.test(xlmAmount) || Number(xlmAmount) <= 0) throw new Error('Enter a positive Testnet XLM amount with at most seven decimals.');
      prepareAttempted = true;
      const prepare = await api<Prepared>('/payments/stellar/prepare', json({ requestId: request.id, source, amountAsset: xlmAmount, paymentId: prepared?.paymentId }));
      setPrepared(prepare);
      prepareSucceeded = true;
      const signed = await FreighterApi.signTransaction(prepare.unsignedXdr, { networkPassphrase: prepare.networkPassphrase, address: source });
      if (signed.error || !signed.signedTxXdr) throw new Error('Freighter did not return a signed transaction.');
      submitAttempted = true;
      const result = await api<{ payment: Payment; explorerUrl: string }>(`/payments/${prepare.paymentId}/stellar/submit`, json({ signedXdr: signed.signedTxXdr }));
      setExplorerUrl(result.explorerUrl); setMessage(`Stellar Testnet transaction verified: ${result.payment.stellarTxHash}. This is not proof of electricity delivery.`); setPrepared(null); onRefresh();
    } catch (reason) {
      const apiReason = reason as ApiError;
      setError(reason instanceof Error ? reason.message : apiReason.message || 'Stellar payment could not be verified.');
      if (submitAttempted || (prepareAttempted && !prepareSucceeded)) setPrepared(null);
    } finally { setBusy(false); }
  };
  return <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4"><div className="flex flex-wrap items-center justify-between gap-2"><p className="text-xs font-bold uppercase tracking-wide text-slate-500">Payment demonstration</p><span className="text-[10px] font-semibold text-slate-400">Stellar Testnet · optional</span></div><p className="mt-2 text-xs leading-5 text-slate-500">Record a demo entry or sign a real Testnet XLM payment with Freighter. Naira plan price is a reference, not an automatic conversion or settlement.</p><div className="mt-3 flex flex-col gap-2 sm:flex-row"><button className="btn-ghost !py-2" disabled={busy} onClick={demoPayment}>Record demo payment</button><button className="btn-primary !py-2" disabled={busy} onClick={stellarPayment}>{busy ? 'Waiting for verification…' : 'Pay with Freighter / Testnet'}</button></div><div className="mt-3 flex items-center gap-2"><label className="text-xs font-semibold text-slate-500" htmlFor={`xlm-${request.id}`}>Testnet amount (XLM)</label><input id={`xlm-${request.id}`} className="input !w-28 !py-1.5" value={xlmAmount} onChange={(event) => { setXlmAmount(event.target.value); setPrepared(null); }} /></div><p className="mt-2 text-[11px] leading-4 text-amber-700">Real payment requires a funded Testnet consumer account and a provider-configured Testnet public destination. Demo providers start without one; configure a real public address in the provider profile. Failures are shown honestly.</p>{message && <p className="mt-3 rounded-lg bg-emerald-50 p-3 text-xs leading-5 text-emerald-800">{message}{explorerUrl && <a href={explorerUrl} target="_blank" rel="noreferrer" className="ml-2 font-bold underline">View transaction ↗</a>}</p>}{error && <p className="mt-3 rounded-lg bg-red-50 p-3 text-xs leading-5 text-red-700">{error}</p>}</div>;
}
