import { useCallback, useEffect, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { api, apiDownload, formatDate, patch } from '../lib/api';
import { useAuth } from '../lib/auth';
import type { ProviderVerificationDocument, VerificationSubmission, VerificationStatus } from '../lib/types';
import { useThemeMode } from '../lib/useThemeMode';
import { ErrorState, Loading, StatusBadge } from '../components/ui';

function documentsForReview(value: unknown): ProviderVerificationDocument[] {
  if (!Array.isArray(value)) return [];
  return value.filter((document): document is ProviderVerificationDocument => Boolean(
    document && typeof document === 'object'
    && 'id' in document && typeof document.id === 'string'
    && 'name' in document && typeof document.name === 'string'
    && 'category' in document && typeof document.category === 'string'
    && 'contentType' in document && typeof document.contentType === 'string'
    && 'size' in document && typeof document.size === 'number'
    && 'storagePath' in document && typeof document.storagePath === 'string',
  ));
}

function fileSize(bytes: number) {
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function InternalVerificationReviewPage() {
  const { user, loading: authLoading, logout } = useAuth();
  const navigate = useNavigate();
  const { darkMode, toggleDarkMode } = useThemeMode();
  const [submissions, setSubmissions] = useState<VerificationSubmission[]>([]);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const result = await api<{ submissions: VerificationSubmission[] }>('/admin/verifications');
      setSubmissions(result.submissions);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Review queue could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { if (user?.role === 'admin') void load(); }, [user, load]);

  if (authLoading) return <Loading label="Checking reviewer access…" />;
  if (!user) return <Navigate to="/internal/signin" replace />;
  if (user.role !== 'admin') return <Navigate to="/signin" replace />;

  const decide = async (submission: VerificationSubmission, status: Extract<VerificationStatus, 'Verified (platform)' | 'Rejected'>) => {
    const note = (notes[submission.record.id] ?? '').trim();
    if (note.length < 3) {
      setError('Add a short review note before recording a decision.');
      return;
    }
    const documents = documentsForReview(submission.record.documents);
    if (status === 'Verified (platform)' && documents.length === 0) {
      setError('A provider must have at least one submitted document before platform verification.');
      return;
    }
    setSaving(submission.record.id);
    setError('');
    setNotice('');
    try {
      await api(`/admin/providers/${encodeURIComponent(submission.provider.id)}/verification`, patch({
        status,
        note,
        documents: documents.map((document) => ({ name: document.name, type: document.category, reference: document.storagePath })),
      }));
      setNotice(status === 'Verified (platform)' ? `${submission.provider.name} marked Verified (platform).` : `Review decision recorded for ${submission.provider.name}.`);
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'The verification decision could not be saved.');
    } finally {
      setSaving(null);
    }
  };

  const download = async (submission: VerificationSubmission, document: ProviderVerificationDocument) => {
    setError('');
    try {
      const blob = await apiDownload(`/admin/providers/${encodeURIComponent(submission.provider.id)}/verification/documents/${encodeURIComponent(document.id)}`);
      const url = URL.createObjectURL(blob);
      const anchor = window.document.createElement('a');
      anchor.href = url;
      anchor.download = document.name;
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'The private document could not be downloaded.');
    }
  };

  return <main className="min-h-screen bg-slate-50">
    <header className="border-b border-slate-200 bg-white">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-6">
        <div><p className="text-xs font-bold uppercase tracking-widest text-electric-700">PowerCircle · Internal</p><h1 className="mt-1 text-lg font-extrabold text-forest-900">Provider verification review</h1></div>
        <div className="flex flex-wrap items-center gap-2"><span className="hidden text-xs text-slate-500 sm:block">{user.email}</span><button type="button" className="btn-ghost !min-h-10 !px-3 !py-2 !text-xs" onClick={toggleDarkMode} aria-pressed={darkMode} aria-label={`Switch to ${darkMode ? 'light' : 'dark'} mode`}>{darkMode ? 'Light mode' : 'Dark mode'}</button><button className="btn-ghost !min-h-10 !px-3 !py-2 !text-xs" onClick={() => { logout(); navigate('/internal/signin', { replace: true }); }}>Sign out</button></div>
      </div>
    </header>
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <div className="mb-6 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-900"><strong>Confidential provider documents.</strong> Review only for provider verification. Downloads are private; do not forward documents or treat platform review as a regulatory licence.</div>
      {notice && <p className="mb-5 rounded-xl bg-emerald-50 p-4 text-sm text-emerald-800" role="status">{notice}</p>}
      {error && <div className="mb-5"><ErrorState message={error} retry={load} /></div>}
      <div className="mb-4 flex items-center justify-between gap-3"><div><h2 className="text-xl font-bold text-forest-900">Pending submissions</h2><p className="mt-1 text-sm text-slate-500">Only the newest pending document submission for each provider appears here.</p></div><button className="btn-ghost !py-2" onClick={() => void load()} disabled={loading}>Refresh queue</button></div>
      {loading ? <Loading label="Loading verification submissions…" /> : submissions.length === 0 ? <section className="card p-8 text-center"><h3 className="font-bold text-forest-900">No pending provider submissions</h3><p className="mt-2 text-sm text-slate-500">New provider documents will appear here after submission.</p></section> : <div className="space-y-5">{submissions.map((submission) => {
        const documents = documentsForReview(submission.record.documents);
        const busy = saving === submission.record.id;
        return <section key={submission.record.id} className="card p-5 sm:p-6">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start"><div><div className="flex flex-wrap items-center gap-2"><h3 className="text-lg font-bold text-forest-900">{submission.provider.name}</h3><StatusBadge status={submission.provider.verification} /></div><p className="mt-1 text-sm text-slate-600">{submission.provider.category} · {submission.owner?.name ?? 'Provider owner'}{submission.owner?.email ? ` · ${submission.owner.email}` : ''}</p></div><p className="text-xs text-slate-400">Submitted {formatDate(submission.record.createdAt)}</p></div>
          {submission.provider.regulatoryNote && <div className="mt-4 rounded-lg bg-slate-50 p-3"><p className="text-[11px] font-bold uppercase tracking-wide text-slate-400">Provider’s regulatory note</p><p className="mt-1 text-sm leading-5 text-slate-600">{submission.provider.regulatoryNote}</p></div>}
          <div className="mt-4"><h4 className="text-sm font-bold text-slate-800">Submitted documents ({documents.length})</h4>{documents.length ? <ul className="mt-2 space-y-2">{documents.map((document) => <li key={document.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 p-3"><div><p className="text-sm font-semibold text-slate-800">{document.name}</p><p className="mt-1 text-xs text-slate-500">{document.category} · {fileSize(document.size)} · {document.contentType}</p></div><button className="text-xs font-bold text-forest-700 underline" onClick={() => void download(submission, document)}>Download securely</button></li>)}</ul> : <p className="mt-2 text-sm text-amber-700">No document metadata was attached.</p>}</div>
          <div className="mt-5 border-t border-slate-100 pt-4"><label className="label" htmlFor={`review-note-${submission.record.id}`}>Review note (required)</label><textarea id={`review-note-${submission.record.id}`} className="input mt-1" rows={2} minLength={3} maxLength={1000} value={notes[submission.record.id] ?? ''} onChange={(event) => setNotes((current) => ({ ...current, [submission.record.id]: event.target.value }))} placeholder="Summarize what was checked or what is missing" />
            <div className="mt-3 flex flex-wrap justify-end gap-2"><button className="btn-ghost !border-red-200 !text-red-700" disabled={busy || !notes[submission.record.id]?.trim()} onClick={() => void decide(submission, 'Rejected')}>{busy ? 'Saving…' : 'Request changes'}</button><button className="btn-primary" disabled={busy || documents.length === 0 || !notes[submission.record.id]?.trim()} onClick={() => void decide(submission, 'Verified (platform)')}>{busy ? 'Saving…' : 'Mark verified'}</button></div>
          </div>
        </section>;
      })}</div>}
    </div>
  </main>;
}
