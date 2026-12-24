import { useState, type ChangeEvent } from 'react';
import { api, apiDownload, apiUpload, json, formatDate } from '../lib/api';
import type { ProviderVerificationDocument, VerificationRecord } from '../lib/types';
import { ErrorState, StatusBadge, VerificationRecordBadge } from './ui';

const MAX_FILE_SIZE = 10 * 1024 * 1024;
const MAX_DOCUMENTS = 10;
const DOCUMENT_CATEGORIES = [
  'CAC registration',
  'NERC licence or permit',
  'Company identity or authorization',
  'Proof of business address',
  'Other supporting document',
] as const;
type PendingFile = { key: string; file: File; category: ProviderVerificationDocument['category'] };

function submittedDocuments(record: VerificationRecord): ProviderVerificationDocument[] {
  if (!Array.isArray(record.documents)) return [];
  return record.documents.filter((document): document is ProviderVerificationDocument => Boolean(
    document && typeof document === 'object'
    && 'id' in document && typeof document.id === 'string'
    && 'name' in document && typeof document.name === 'string'
    && 'category' in document && typeof document.category === 'string'
    && 'contentType' in document && typeof document.contentType === 'string'
    && 'size' in document && typeof document.size === 'number'
    && 'storagePath' in document && typeof document.storagePath === 'string',
  ));
}

function displaySize(bytes: number) {
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function ProviderVerificationDocuments({ records, onSubmitted }: {
  records: VerificationRecord[];
  onSubmitted: () => void;
}) {
  const [queue, setQueue] = useState<PendingFile[]>([]);
  const [uploaded, setUploaded] = useState<ProviderVerificationDocument[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const addFiles = (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    event.target.value = '';
    setError('');
    const remaining = MAX_DOCUMENTS - queue.length - uploaded.length;
    if (files.length > remaining) {
      setError(`You can submit up to ${MAX_DOCUMENTS} documents at a time.`);
      return;
    }
    const valid: PendingFile[] = [];
    for (const file of files) {
      if (!['application/pdf', 'image/jpeg', 'image/png'].includes(file.type)) {
        setError(`${file.name}: choose a PDF, JPG or PNG file.`);
        continue;
      }
      if (file.size < 1 || file.size > MAX_FILE_SIZE) {
        setError(`${file.name}: each file must be smaller than 10 MB.`);
        continue;
      }
      valid.push({ key: `${file.name}-${file.size}-${file.lastModified}-${Math.random()}`, file, category: 'CAC registration' });
    }
    setQueue((current) => [...current, ...valid]);
  };

  const updateCategory = (key: string, category: PendingFile['category']) => {
    setQueue((current) => current.map((item) => item.key === key ? { ...item, category } : item));
  };

  const submit = async () => {
    if (!queue.length && !uploaded.length) return;
    setBusy(true);
    setError('');
    setMessage('');
    let remaining = [...queue];
    const uploadedNow: ProviderVerificationDocument[] = [];
    while (remaining.length) {
      const item = remaining[0];
      try {
        const result = await apiUpload<{ document: ProviderVerificationDocument }>('/provider/me/verification/documents', item.file, item.category);
        uploadedNow.push(result.document);
        remaining = remaining.slice(1);
      } catch (reason) {
        setUploaded((current) => [...current, ...uploadedNow]);
        setQueue(remaining);
        setError(reason instanceof Error ? reason.message : `Could not upload ${item.file.name}.`);
        setBusy(false);
        return;
      }
    }
    setQueue([]);
    const documents = [...uploaded, ...uploadedNow];
    setUploaded(documents);
    try {
      await api('/provider/me/verification', json({ documents }));
      setUploaded([]);
      setMessage('Documents submitted securely. Your provider status is pending platform review.');
      onSubmitted();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Documents uploaded, but the submission could not be completed. Retry submission below.');
    } finally {
      setBusy(false);
    }
  };

  const submittedRecords = records.filter((record) => submittedDocuments(record).length > 0);

  const download = async (document: ProviderVerificationDocument) => {
    setError('');
    try {
      const blob = await apiDownload(`/provider/me/verification/documents/${encodeURIComponent(document.id)}`);
      const url = URL.createObjectURL(blob);
      const anchor = window.document.createElement('a');
      anchor.href = url;
      anchor.download = document.name;
      anchor.click();
      URL.revokeObjectURL(url);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'The document could not be downloaded.');
    }
  };

  return <section className="card p-6" aria-labelledby="provider-verification-title">
    <div>
      <p className="text-xs font-bold uppercase tracking-widest text-electric-600">Private document submission</p>
      <h2 id="provider-verification-title" className="mt-1 text-lg font-bold text-forest-900">Submit provider verification documents</h2>
      <p className="mt-2 text-sm leading-6 text-slate-600">Upload company registration, applicable licences, or other evidence that helps confirm your provider identity. Files are stored privately and are not displayed on your public listing. Platform review is not regulatory licensing or independent verification.</p>
      <p className="mt-2 text-xs leading-5 text-amber-700">PDF, JPG or PNG · up to 10 MB per file · maximum {MAX_DOCUMENTS} per submission. Do not upload passwords, wallet secrets, recovery phrases, or unnecessary customer/personal data.</p>
    </div>

    {message && <p className="mt-4 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800" role="status">{message}</p>}
    {error && <div className="mt-4"><ErrorState message={error} /></div>}

    <div className="mt-5">
      <label className="label" htmlFor="verification-document-files">Choose documents</label>
      <input id="verification-document-files" type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" multiple className="input mt-1" onChange={addFiles} disabled={busy || queue.length + uploaded.length >= MAX_DOCUMENTS} />
    </div>

    {queue.length > 0 && <div className="mt-4 space-y-3">
      {queue.map((item) => <div key={item.key} className="grid gap-3 rounded-xl border border-slate-200 p-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <div><p className="truncate text-sm font-semibold text-slate-800">{item.file.name}</p><p className="mt-1 text-xs text-slate-400">{displaySize(item.file.size)}</p></div>
        <div><label className="label" htmlFor={`category-${item.key}`}>Document type</label><select id={`category-${item.key}`} className="input" value={item.category} onChange={(event) => updateCategory(item.key, event.target.value as PendingFile['category'])}>{DOCUMENT_CATEGORIES.map((category) => <option key={category}>{category}</option>)}</select></div>
        <button type="button" className="btn-ghost !py-2 text-red-700" onClick={() => setQueue((current) => current.filter((queued) => queued.key !== item.key))} disabled={busy}>Remove</button>
      </div>)}
    </div>}

    {uploaded.length > 0 && <p className="mt-4 rounded-lg bg-slate-50 p-3 text-xs leading-5 text-slate-600">{uploaded.length} file{uploaded.length === 1 ? '' : 's'} uploaded to private storage and ready to submit. If submission failed, choose “Submit for platform review” to retry.</p>}
    <button type="button" className="btn-primary mt-4" onClick={submit} disabled={busy || (!queue.length && !uploaded.length)}>{busy ? 'Uploading and submitting…' : 'Submit for platform review'}</button>

    <div className="mt-7 border-t border-slate-100 pt-5">
      <h3 className="text-sm font-bold text-forest-900">Submitted documents & status</h3>
      <div className="mt-3 space-y-3">
        {submittedRecords.length ? submittedRecords.map((record) => {
          const documents = submittedDocuments(record);
          return <div key={record.id} className="rounded-xl border border-slate-200 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2"><div className="flex items-center gap-2"><StatusBadge status={record.status} /><VerificationRecordBadge demo={record.demo} /></div><span className="text-xs text-slate-400">Submitted {formatDate(record.createdAt)}</span></div>
            <p className="mt-2 text-xs leading-5 text-slate-600">{record.note}</p>
            {documents.length > 0 && <ul className="mt-3 space-y-2">{documents.map((document) => <li key={document.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2"><div><p className="text-xs font-semibold text-slate-700">{document.name}</p><p className="text-[11px] text-slate-400">{document.category} · {displaySize(document.size)}</p></div><button type="button" className="text-xs font-bold text-forest-700 underline" onClick={() => void download(document)}>Download privately</button></li>)}</ul>}
          </div>;
        }) : <div className="rounded-xl border border-slate-200 p-4"><StatusBadge status="Not verified" /><p className="mt-2 text-xs leading-5 text-slate-600">No verification documents have been uploaded and submitted for this listing yet. Submit at least one document to enter platform review.</p></div>}
      </div>
    </div>
  </section>;
}
