export interface PublicProviderSource {
  label: string;
  url: string;
  published?: string;
  updated?: string;
  accessed: string;
  note?: string;
}

/**
 * Public information only. These sources are not PowerCircle onboarding,
 * verification, partnership, tariff confirmation, or service guarantees.
 */
export const PUBLIC_PROVIDER_SOURCES: Record<string, PublicProviderSource[]> = {
  'provider-darway-coast-nigeria': [
    { label: 'Darway Coast — Our Projects', url: 'https://darwaycoast.com/our-services/our-projects/', accessed: '2026-12-21' },
    { label: 'IFC — Darway DARES investment information', url: 'https://disclosures.ifc.org/project-detail/SII/51085/darway-dares', published: '2025-10-01', updated: '2026-07-31', accessed: '2026-12-21' },
    { label: 'IFC and Norfund — DARES announcement', url: 'https://www.ifc.org/en/pressroom/2026/ifc-and-norfund-expand-energy-access-for-homes-and-businesses-in-underserved-commu', published: '2026-04-29', accessed: '2026-12-21' },
  ],
  'provider-gve-projects': [
    { label: 'GVE — Our Projects', url: 'https://gve-group.com/projects/', accessed: '2026-12-21' },
    { label: 'GVE — Shimankar Community project', url: 'https://gve-group.com/shimankar-community-plateau-state-formally-welcomes-gve-solar-energy-solution/', published: '2020-12-03', accessed: '2026-12-21' },
    { label: 'GVE — project impact article', url: 'https://gve-group.com/it-takes-a-global-community-to-create-energy-access-for-all-the-positive-impact-on-humanity/', published: '2020-08-16', accessed: '2026-12-21' },
    { label: 'NERC — List of Licencees (regulatory records)', url: 'https://nerc.gov.ng/need-help/services/licencees/', accessed: '2026-12-21' },
  ],
  'provider-prado-power': [
    { label: 'IFC — Prado_DARES environmental and social review', url: 'https://disclosures.ifc.org/project-detail/ESRS/50862/prado_dares', published: '2025-09-30', updated: '2026-04-02', accessed: '2026-12-21' },
    { label: 'IFC and Norfund — DARES announcement', url: 'https://www.ifc.org/en/pressroom/2026/ifc-and-norfund-expand-energy-access-for-homes-and-businesses-in-underserved-commu', published: '2026-04-29', accessed: '2026-12-21' },
  ],
  'provider-privida-power': [
    { label: 'PriVida — completed off-grid solar projects', url: 'https://www.prividaenergy.com/news/off-grid-solar-projects/', published: '2026-02-25', accessed: '2026-12-21' },
    { label: 'PriVida — eleven Kogi mini-grids (ongoing project notice)', url: 'https://www.prividaenergy.com/news/expanding-reliable-energy-access-through-the-development-construction-and-commissioning-of-eleven-11-mini-grids/', published: '2026-02-25', accessed: '2026-12-21' },
    { label: 'IFC and Norfund — DARES announcement', url: 'https://www.ifc.org/en/pressroom/2026/ifc-and-norfund-expand-energy-access-for-homes-and-businesses-in-underserved-commu', published: '2026-04-29', accessed: '2026-12-21' },
  ],
  'provider-husk-power-nigeria': [
    { label: 'NERC — List of Licencees (regulatory records)', url: 'https://nerc.gov.ng/need-help/services/licencees/', accessed: '2026-12-21' },
    { label: 'IFC — Husk Minigrids environmental and social review', url: 'https://disclosures.ifc.org/project-detail/ESRS/47529/husk-minigrids', published: '2024-05-24', updated: '2025-05-31', accessed: '2026-12-21' },
    { label: 'IFC and Canada — Husk investment announcement', url: 'https://www.ifc.org/en/pressroom/2025/ifc-and-canada-invest-in-husk-to-catalyze-solar-powered-economic-growth-in-rural-n', published: '2025-05-13', accessed: '2026-12-21' },
  ],
  'provider-powergen-renewable-energy-nigeria': [
    { label: 'PowerGen — Toto Community Mini Grid Project', url: 'https://powergen-renewable-energy.com/pf/toto-project/', accessed: '2026-12-21' },
    { label: 'Gold Standard — Toto project registry', url: 'https://registry.goldstandard.org/projects/details/3852', accessed: '2026-12-21', note: 'The registry documents the exact company name PowerGen Renewable Energy Nigeria Limited; this is not PowerCircle verification or partnership.' },
    { label: 'PowerGen — CSS Farms solar installation', url: 'https://powergen-renewable-energy.com/pf/css-farms/', accessed: '2026-12-21' },
    { label: 'PowerGen — Mini-Grid Project of the Year 2023', url: 'https://powergen-renewable-energy.com/mini-grid-project-of-the-year-2023/', accessed: '2026-12-21' },
  ],
};
