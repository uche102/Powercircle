import { useState } from 'react';
import { useVarialWallet } from '../lib/varialWalletContext';
import type { PlanForAnchor } from '../lib/stellarPlanAnchor';
import { createPlanProofDocument } from '../lib/planProofDocument';
import { PLAN_ANCHOR_FEE_XLM, PLAN_ANCHOR_PROOF_STORAGE_KEY } from '../lib/stellarPlanAnchorConstants';

type AnchorProof = { commitment: string; salt: string; createdAt: string; transactionHash: string; address: string };

function readLastProof(): AnchorProof | null {
  try {
    const saved = JSON.parse(localStorage.getItem(PLAN_ANCHOR_PROOF_STORAGE_KEY) || '[]') as unknown;
    if (!Array.isArray(saved)) return null;
    const last = saved[saved.length - 1] as Partial<AnchorProof> | undefined;
    if (!last || !/^[0-9a-f]{64}$/i.test(last.commitment ?? '') || !/^[0-9a-f]{64}$/i.test(last.salt ?? '') || !/^[0-9a-f]{64}$/i.test(last.transactionHash ?? '') || typeof last.address !== 'string' || typeof last.createdAt !== 'string') return null;
    return last as AnchorProof;
  } catch { return null; }
}

function errorMessage(reason: unknown) {
  if (reason && typeof reason === 'object') {
    const response = reason as { response?: { data?: { extras?: { result_codes?: { operations?: string[]; transaction?: string } }; detail?: string } } };
    const codes = response.response?.data?.extras?.result_codes;
    if (codes?.operations?.includes('op_low_reserve')) return 'This Testnet account needs more available XLM for the first plan data entry reserve (0.5 XLM). It is locked reserve, not a fee; no payment was sent.';
    if (codes?.transaction === 'tx_insufficient_fee') return 'The network requires a higher fee right now. No payment was sent; try again later.';
    if (response.response?.data?.detail) return response.response.data.detail;
  }
  return reason instanceof Error && reason.message ? reason.message : 'The plan could not be anchored. Check your Testnet wallet and try again.';
}

export function EnergyPlanAnchor({ plan }: { plan: PlanForAnchor }) {
  const { wallet, connecting, connect, error: walletError } = useVarialWallet();
  const [anchoring, setAnchoring] = useState(false);
  const [downloadingProof, setDownloadingProof] = useState(false);
  const [error, setError] = useState('');
  const [justAnchored, setJustAnchored] = useState(false);
  const [proof, setProof] = useState<AnchorProof | null>(readLastProof);

  const connectWallet = async () => {
    setError('');
    try { await connect(); }
    catch (reason) { setError(errorMessage(reason)); }
  };

  const anchor = async () => {
    if (!wallet) return;
    setError('');
    setJustAnchored(false);
    setAnchoring(true);
    try {
      const { anchorPlanOnTestnet } = await import('../lib/stellarPlanAnchor');
      const result = await anchorPlanOnTestnet(wallet.address, plan);
      setProof(result);
      setJustAnchored(true);
      try {
        const previous = JSON.parse(localStorage.getItem(PLAN_ANCHOR_PROOF_STORAGE_KEY) || '[]') as unknown[];
        const safePrevious = Array.isArray(previous) ? previous : [];
        localStorage.setItem(PLAN_ANCHOR_PROOF_STORAGE_KEY, JSON.stringify([...safePrevious, result].slice(-20)));
      } catch { /* The transaction is valid even if browser storage is unavailable. */ }
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setAnchoring(false);
    }
  };

  const downloadProof = async () => {
    if (!proof) return;
    setError('');
    setDownloadingProof(true);
    try {
      const file = await createPlanProofDocument(proof);
      const url = URL.createObjectURL(file);
      const anchorElement = document.createElement('a');
      anchorElement.href = url;
      anchorElement.download = `powercircle-plan-proof-${proof.transactionHash.slice(0, 10)}.docx`;
      document.body.appendChild(anchorElement);
      anchorElement.click();
      anchorElement.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      setError('Could not create the Word proof document. Please try again.');
    } finally {
      setDownloadingProof(false);
    }
  };

  return <section className="mt-8 rounded-2xl border border-indigo-200 bg-indigo-50/70 p-5 sm:p-6" aria-labelledby="stellar-anchor-heading">
    <p className="text-xs font-bold uppercase tracking-widest text-indigo-700">Optional · Stellar Testnet</p>
    <h2 id="stellar-anchor-heading" className="mt-2 text-xl font-extrabold text-forest-900">Anchor a private proof of your plan</h2>
    <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-600">PowerCircle creates a salted fingerprint of your current appliance plan and writes only that fingerprint to your Stellar account. Appliance names, usage, tariff and meter readings stay in this browser. Your wallet address and transaction are public on Testnet.</p>
    <div className="mt-3 rounded-xl border border-indigo-200/80 bg-white/70 p-3 text-xs leading-5 text-slate-600">
      <strong className="text-slate-800">Small, fixed fee:</strong> PowerCircle requests 100 stroops (0.00001 XLM) for one operation. This is not a payment. Adding the data entry for the first time can also lock 0.5 XLM as account reserve; that is not a fee and is released if the entry is removed. Testnet XLM has no real-world value.
    </div>
    {!wallet ? <button type="button" className="btn-primary mt-4" onClick={connectWallet} disabled={connecting}>{connecting ? 'Connecting…' : 'Connect VARIAL on Testnet'}</button>
      : <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center"><p className="min-w-0 break-all text-xs text-slate-600">Connected to Testnet · {wallet.address}</p><button type="button" className="btn-primary shrink-0" onClick={anchor} disabled={anchoring}>{anchoring ? 'Waiting for wallet and network…' : 'Anchor this plan · 0.00001 XLM fee'}</button></div>}
    {(error || walletError) && <p className="mt-3 text-sm font-semibold text-red-700" role="alert">{error || walletError}</p>}
    {proof && <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-4" role="status">
      <p className="text-sm font-bold text-emerald-900">{justAnchored ? 'Plan fingerprint recorded on Stellar Testnet.' : 'Latest saved Testnet plan anchor (may be an earlier version).'}</p>
      <p className="mt-1 break-all text-xs text-emerald-900">SHA-256 · {proof.commitment}</p>
      <a className="mt-2 inline-block break-all text-xs font-semibold text-emerald-800 underline" href={`https://stellar.expert/explorer/testnet/tx/${proof.transactionHash}`} target="_blank" rel="noreferrer">View transaction · {proof.transactionHash}</a>
      <p className="mt-2 text-xs leading-5 text-emerald-800">Download a Word document with the private salt and transaction details. It contains no appliance data.</p>
      <button type="button" className="btn-ghost mt-2 !min-h-9 !px-3 !py-1.5 text-xs" onClick={downloadProof} disabled={downloadingProof}>{downloadingProof ? 'Preparing Word document…' : 'Download private proof (.docx)'}</button>
    </div>}
  </section>;
}
