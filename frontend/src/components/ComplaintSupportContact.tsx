import { COMPLAINT_SUPPORT_EMAIL } from '../lib/contact';

export function ComplaintSupportContact({ footer = false }: { footer?: boolean }) {
  return <p className={footer ? 'mt-3 text-xs leading-5 text-emerald-50/70' : 'mt-3 rounded-lg bg-slate-50 p-3 text-xs leading-5 text-slate-600'}>
    For complaint follow-up, email{' '}
    <a className={footer ? 'font-semibold text-white underline' : 'font-semibold text-forest-700 underline'} href={`mailto:${COMPLAINT_SUPPORT_EMAIL}?subject=PowerCircle%20complaint`}>
      {COMPLAINT_SUPPORT_EMAIL}
    </a>.
  </p>;
}
