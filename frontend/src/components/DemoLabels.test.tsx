import { type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { Provider } from '../lib/types';
import { ProviderCard } from './ProviderCard';
import { DemoNotice, ReviewDemoLabel, TestnetDemoBadge, VerificationRecordBadge } from './ui';
import { ProviderEvidence } from './ProviderEvidence';

vi.mock('react-router-dom', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-router-dom')>();
  return {
    ...actual,
    Link: ({ to, children }: { to: string; children: ReactNode }) => <a href={to}>{children}</a>,
  };
});

const provider: Provider = {
  id: 'demo-provider-greengrid', userId: 'demo-user-greengrid', name: 'GreenGrid Demo',
  description: 'Fictional demonstration provider.', category: 'Solar',
  verification: 'Verified (platform)', regulatoryNote: 'Demo verification only; not regulatory licensing.',
  serviceAreas: [{ state: 'Lagos', cities: ['Ikeja'] }], services: [],
  plans: [{ id: 'demo-plan-greengrid-monthly', name: 'Demo plan', priceNGN: 1000, unit: 'per month', billing: 'Monthly', description: 'Demo plan' }],
  requirements: [], residential: true, commercial: true, available: true,
  rating: 5, reviewCount: 1, demo: true,
};

function renderCard(demo: boolean) {
  return renderToStaticMarkup(<ProviderCard provider={{ ...provider, demo }} />);
}

describe('demo labels in the frontend', () => {
  it('labels fictional providers as Demo Provider without mislabeling the review count', () => {
    const html = renderCard(true);
    expect(html).toContain('Demo Provider');
    expect(html).toContain('Fictional demo listing');
    expect(html).toContain('(1 reviews)');
  });

  it('does not label regular providers as demo', () => {
    const html = renderCard(false);
    expect(html).not.toContain('Demo Provider');
    expect(html).not.toContain('Fictional demo listing');
    expect(html).toContain('reviews');
  });

  it('distinguishes fictional demo reviews from consumer reviews', () => {
    expect(renderToStaticMarkup(<ReviewDemoLabel demo={true} />)).toContain('Fictional demo review');
    expect(renderToStaticMarkup(<ReviewDemoLabel demo={false} />)).toContain('Consumer review');
  });

  it('distinguishes demo verification history from platform review history', () => {
    expect(renderToStaticMarkup(<VerificationRecordBadge demo={true} />)).toContain('Demo verification record');
    expect(renderToStaticMarkup(<VerificationRecordBadge demo={false} />)).toContain('Platform review record');
    expect(renderToStaticMarkup(<DemoNotice />)).toContain('not regulatory licensing or independent verification');
  });

  it('renders planned and operational evidence separately with source metadata', () => {
    const html = renderToStaticMarkup(<ProviderEvidence provider={{
      ...provider, demo: false, testnetDemo: false, available: false,
      serviceAreas: [{ state: 'Nasarawa', cities: ['Kiguna', 'Planned community'] }],
      evidence: [
        { id: 'evidence-operational', state: 'Nasarawa', community: 'Kiguna', lga: 'Lafia', projectStatus: 'operational', locationPrecision: 'community', sourceUrl: 'https://example.com/operating', evidenceDate: '2024-01-01', checkedAt: '2026-12-21', createdAt: '2026-12-21', updatedAt: '2026-12-21' },
        { id: 'evidence-planned', state: 'Nasarawa', community: 'Planned community', lga: 'Doma', projectStatus: 'planned', locationPrecision: 'community', sourceUrl: 'https://example.com/planned', evidenceDate: '2025-01-01', checkedAt: '2026-12-21', createdAt: '2026-12-21', updatedAt: '2026-12-21' },
      ],
    }} />);
    expect(html).toContain('Operational');
    expect(html).toContain('Planned');
    expect(html).toContain('Lafia LGA');
    expect(html).toContain('https://example.com/planned');
    expect(html).toContain('not current availability');
  });

  it('labels the platform-owned Testnet demo without physical coverage', () => {
    expect(renderToStaticMarkup(<TestnetDemoBadge />)).toContain('PowerCircle Testnet Demo Provider');
    expect(renderToStaticMarkup(<ProviderEvidence provider={{ ...provider, testnetDemo: true, serviceAreas: [] }} />)).toContain('no physical service area');
  });
});
