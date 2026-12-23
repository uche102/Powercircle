import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { ComplaintSupportContact } from './ComplaintSupportContact';
import { COMPLAINT_SUPPORT_EMAIL } from '../lib/contact';

describe('complaint support contact', () => {
  it('publishes the selected complaint email as a mailto contact', () => {
    const markup = renderToStaticMarkup(<ComplaintSupportContact />);
    expect(markup).toContain(COMPLAINT_SUPPORT_EMAIL);
    expect(markup).toContain(`mailto:${COMPLAINT_SUPPORT_EMAIL}?subject=PowerCircle%20complaint`);
  });

  it('uses a footer-readable public style', () => {
    const markup = renderToStaticMarkup(<ComplaintSupportContact footer />);
    expect(markup).toContain('text-emerald-50/70');
    expect(markup).toContain(COMPLAINT_SUPPORT_EMAIL);
  });
});
