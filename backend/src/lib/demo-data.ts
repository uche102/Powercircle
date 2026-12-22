import type { Plan, Provider, ProviderCategory, Review, Service, ServiceArea } from '../types.js';
import {
  TESTNET_DEMO_PLAN_ID, TESTNET_DEMO_PLAN_PRICE_NGN, TESTNET_DEMO_PROVIDER_ID,
  TESTNET_DEMO_PROVIDER_USER_ID,
} from './demo-records.js';

// Zero-database demonstration fixture only. Real company listings in
// PostgreSQL/Supabase are maintained separately and never seeded from this file.

export interface NigerianLocation { state: string; cities: string[]; }

export const NIGERIAN_LOCATIONS: NigerianLocation[] = [
  { state: 'Abia', cities: ['Umuahia', 'Aba', 'Arochukwu'] },
  { state: 'Adamawa', cities: ['Yola', 'Mubi', 'Numan'] },
  { state: 'Akwa Ibom', cities: ['Uyo', 'Eket', 'Ikot Ekpene'] },
  { state: 'Anambra', cities: ['Awka', 'Onitsha', 'Nnewi'] },
  { state: 'Bauchi', cities: ['Bauchi', 'Janjuwa', 'Alkaleri'] },
  { state: 'Bayelsa', cities: ['Yenagoa', 'Ogbia', 'Sagbama'] },
  { state: 'Benue', cities: ['Makurdi', 'Gboko', 'Otukpo'] },
  { state: 'Borno', cities: ['Maiduguri', 'Bama', 'Dikwa'] },
  { state: 'Cross River', cities: ['Calabar', 'Ugep', 'Ikom'] },
  { state: 'Delta', cities: ['Asaba', 'Warri', 'Sapele'] },
  { state: 'Ebonyi', cities: ['Abakaliki', 'Onueke', 'Afikpo'] },
  { state: 'Edo', cities: ['Benin City', 'Ekpoma', 'Auchi'] },
  { state: 'Ekiti', cities: ['Ado Ekiti', 'Iyin', 'Ikere'] },
  { state: 'Enugu', cities: ['Enugu', 'Nsukka', 'Awgu', 'Oji River'] },
  { state: 'Gombe', cities: ['Gombe', 'Kaltungo', 'Billiri'] },
  { state: 'Imo', cities: ['Owerri', 'Okigwe', 'Orlu'] },
  { state: 'Jigawa', cities: ['Dutse', 'Kazaure', 'Gumel'] },
  { state: 'Kaduna', cities: ['Kaduna', 'Zaria', 'Kafanchan'] },
  { state: 'Kano', cities: ['Kano', 'Wudil', 'Gaya'] },
  { state: 'Katsina', cities: ['Katsina', 'Daura', 'Funtua'] },
  { state: 'Kebbi', cities: ['Birnin Kebbi', 'Argungu', 'Suru'] },
  { state: 'Kogi', cities: ['Lokoja', 'Kabba', 'Anyigba'] },
  { state: 'Kwara', cities: ['Ilorin', 'Offa', 'Omu-Aran'] },
  { state: 'Lagos', cities: ['Ikeja', 'Lekki', 'Yaba', 'Ikorodu', 'Epe'] },
  { state: 'Nasarawa', cities: ['Lafia', 'Keffi', 'Doma'] },
  { state: 'Niger', cities: ['Minna', 'Bida', 'Suleja'] },
  { state: 'Ogun', cities: ['Abeokuta', 'Ijebu Ode', 'Sagamu'] },
  { state: 'Ondo', cities: ['Akure', 'Ondo', 'Oka'] },
  { state: 'Osun', cities: ['Osogbo', 'Ile-Ife', 'Ikirun'] },
  { state: 'Oyo', cities: ['Ibadan', 'Oyo', 'Ogbomosho'] },
  { state: 'Plateau', cities: ['Jos', 'Shendam', 'Barkin Ladi'] },
  { state: 'Rivers', cities: ['Port Harcourt', 'Bonny', 'Obio-Akpor'] },
  { state: 'Sokoto', cities: ['Sokoto', 'Gudu', 'Wamakko'] },
  { state: 'Taraba', cities: ['Jalingo', 'Wukari', 'Bali'] },
  { state: 'Yobe', cities: ['Damaturu', 'Potiskum', 'Geidam'] },
  { state: 'Zamfara', cities: ['Gusau', 'Anka', 'Talata Mafara'] },
  { state: 'Federal Capital Territory', cities: ['Abuja', 'Gwagwalada', 'Kuje'] },
];

const area = (state: string, cities: string[]): ServiceArea => ({ state, cities });
const plan = (id: string, name: string, priceNGN: number, unit: string, billing: Plan['billing'], description: string): Plan => ({ id, name, priceNGN, unit, billing, description });
const service = (id: string, name: string, category: ProviderCategory, plans: Plan[], requirements: string[], description = 'Demonstration electricity service plan.'): Service => ({
  id, name, description, category, residential: true, commercial: true, available: true, requirements, plans,
});

export const DEMO_PROVIDERS: Provider[] = [
  {
    id: 'demo-provider-greengrid', userId: 'demo-user-greengrid', name: 'GreenGrid Demo',
    description: 'Fictional demonstration provider offering rooftop solar and battery-backed electricity for homes and small businesses.',
    category: 'Solar', verification: 'Verified (platform)', regulatoryNote: 'Platform document review only; not a regulatory licence or proof of supply.',
    serviceAreas: [area('Lagos', ['Ikeja', 'Lekki', 'Yaba']), area('Enugu', ['Enugu', 'Nsukka'])],
    services: [service('demo-service-greengrid-home', 'Home solar electricity', 'Solar', [
      plan('demo-plan-greengrid-monthly', 'Home monthly plan', 18500, 'per month', 'Monthly', 'Demo monthly electricity allocation with a provider-managed connection.'),
      plan('demo-plan-greengrid-prepaid', 'Prepaid energy top-up', 5000, 'per top-up', 'Prepaid', 'Demo prepaid energy credit; not a naira-denominated Stellar payment.'),
    ], ['Demo site assessment', 'Provider meter or meter agreement', 'Consumer identification'])],
    plans: [], requirements: [], residential: true, commercial: true, available: true,
    rating: 4.8, reviewCount: 2, demo: true,
  },
  {
    id: 'demo-provider-enugu-sun', userId: 'demo-user-enugusun', name: 'Enugu Sun Demo',
    description: 'Fictional mini-grid demonstration operator serving selected Enugu communities. No real service availability is implied.',
    category: 'Mini-grid', verification: 'Pending verification', regulatoryNote: 'Verification is pending. Mini-grid status and any licence must be independently evidenced.',
    serviceAreas: [area('Enugu', ['Enugu', 'Awgu', 'Oji River'])],
    services: [service('demo-service-enugu-minigrid', 'Community mini-grid subscription', 'Mini-grid', [
      plan('demo-plan-enugu-monthly', 'Community monthly plan', 12000, 'per month', 'Monthly', 'Demo subscription for an eligible household or small shop.'),
    ], ['Proof of service address', 'Mini-grid connection survey', 'Consumer identification'])],
    plans: [], requirements: [], residential: true, commercial: true, available: true,
    rating: 4.5, reviewCount: 1, demo: true,
  },
  {
    id: 'demo-provider-lagoon-ipp', userId: 'demo-user-lagoonipp', name: 'Lagoon IPP Demo',
    description: 'Fictional independent power producer demonstration listing for commercial and industrial customers.',
    category: 'Independent Power Producer', verification: 'Verified (platform)', regulatoryNote: 'Platform review only; regulatory permissions are not represented by this listing.',
    serviceAreas: [area('Rivers', ['Port Harcourt', 'Obio-Akpor']), area('Lagos', ['Ikeja'])],
    services: [service('demo-service-lagoon-industrial', 'Industrial backup electricity', 'Independent Power Producer', [
      plan('demo-plan-lagoon-capacity', 'Capacity subscription', 250000, 'per month', 'Monthly', 'Demo capacity subscription subject to a technical survey.'),
    ], ['Load assessment', 'Commercial registration', 'Site survey'])],
    plans: [], requirements: [], residential: false, commercial: true, available: true, rating: 4.2, reviewCount: 1, demo: true,
  },
  {
    id: 'demo-provider-abuja-power', userId: 'demo-user-abuja-power', name: 'Abuja Power Demo',
    description: 'Fictional commercial energy provider demonstration with battery-backed service options.',
    category: 'Commercial & Industrial', verification: 'Verified (platform)', regulatoryNote: 'Demonstration listing. No regulatory approval or actual electricity supply is claimed.',
    serviceAreas: [area('Federal Capital Territory', ['Abuja', 'Gwagwalada'])],
    services: [service('demo-service-abuja-commercial', 'Commercial battery-backed service', 'Commercial & Industrial', [
      plan('demo-plan-abuja-business', 'Business monthly plan', 75000, 'per month', 'Monthly', 'Demo business electricity subscription.'),
    ], ['Business registration', 'Electrical load survey'])],
    plans: [], requirements: [], residential: false, commercial: true, available: true, rating: 4.6, reviewCount: 1, demo: true,
  },
  {
    id: 'demo-provider-ibadan-battery', userId: 'demo-user-ibadan-battery', name: 'Ibadan Battery Demo',
    description: 'Fictional battery-backed electricity service demonstration for residential and small commercial customers.',
    category: 'Battery-backed', verification: 'Rejected', regulatoryNote: 'This demonstration listing was rejected during platform review; it is not approved or licensed.',
    serviceAreas: [area('Oyo', ['Ibadan', 'Ogbomosho'])],
    services: [service('demo-service-ibadan-battery', 'Battery backup service', 'Battery-backed', [
      plan('demo-plan-ibadan-prepaid', 'Backup credit', 3000, 'per top-up', 'Prepaid', 'Demo prepaid backup-energy credit.'),
    ], ['Device compatibility check', 'Site assessment'])],
    plans: [], requirements: [], residential: true, commercial: true, available: false, rating: 3.9, reviewCount: 1, demo: true,
  },
  {
    id: 'demo-provider-kano-solar', userId: 'demo-user-kano-solar', name: 'Kano Solar Demo',
    description: 'Fictional solar provider demonstration listing for homes in Kano.',
    category: 'Solar', verification: 'Pending verification', regulatoryNote: 'Documents have not yet been reviewed by platform staff; this is not a licence.',
    serviceAreas: [area('Kano', ['Kano', 'Wudil'])],
    services: [service('demo-service-kano-home', 'Residential solar plan', 'Solar', [
      plan('demo-plan-kano-monthly', 'Home monthly plan', 15000, 'per month', 'Monthly', 'Demo monthly home electricity plan.'),
    ], ['Site assessment', 'Consumer identification'])],
    plans: [], requirements: [], residential: true, commercial: false, available: true, rating: 4.1, reviewCount: 1, demo: true,
  },
];

// Flatten service plans for listing cards while retaining services for management.
for (const provider of DEMO_PROVIDERS) {
  provider.plans = provider.services.flatMap((item) => item.plans);
  provider.requirements = provider.services.flatMap((item) => item.requirements);
}

/**
 * A platform-owned payment demonstration, deliberately outside the six real
 * company directory records. It has no physical service area or delivery claim.
 */
export const TESTNET_DEMO_PROVIDER: Provider = {
  id: TESTNET_DEMO_PROVIDER_ID,
  userId: TESTNET_DEMO_PROVIDER_USER_ID,
  name: 'PowerCircle Testnet Demo Provider',
  description: 'Platform-owned Stellar Testnet payment demonstration only. Not a real electricity company, PowerCircle partner, or electricity delivery service.',
  category: 'Solar',
  verification: 'Verified (platform)',
  regulatoryNote: 'Testnet demonstration eligibility only. This is not regulatory licensing, independent verification, or a real provider partnership.',
  serviceAreas: [],
  services: [{
    id: 'demo-service-powercircle-testnet',
    name: 'Testnet payment demonstration (no electricity service)',
    description: 'A simulated Testnet XLM payment workflow with an illustrative NGN reference price. No physical electricity service is offered.',
    category: 'Solar', residential: false, commercial: false, available: true,
    requirements: ['Connect a VARIAL Testnet consumer wallet', 'Review source and destination', 'Testnet XLM only; no naira settlement'],
    plans: [{
      id: TESTNET_DEMO_PLAN_ID,
      name: 'Testnet-only XLM demonstration plan',
      priceNGN: TESTNET_DEMO_PLAN_PRICE_NGN,
      unit: 'per demonstration', billing: 'One-time',
      description: 'Illustrative NGN reference for the backend demonstration quote. Testnet XLM is not NGN settlement and no electricity is delivered.',
    }],
  }],
  plans: [], requirements: [], residential: false, commercial: false, available: true,
  stellarPublicKey: undefined,
  stellarNetwork: 'testnet', stellarWalletVerified: false,
  rating: 0, reviewCount: 0, demo: true, testnetDemo: true,
};
TESTNET_DEMO_PROVIDER.plans = TESTNET_DEMO_PROVIDER.services.flatMap((item) => item.plans);
TESTNET_DEMO_PROVIDER.requirements = TESTNET_DEMO_PROVIDER.services.flatMap((item) => item.requirements);

export const DEMO_REVIEWS: Review[] = [
  { id: 'demo-review-1', providerId: 'demo-provider-greengrid', author: 'Demo customer A', rating: 5, comment: 'Demonstration review: clear plan comparison and request tracking.', createdAt: '2026-01-12T10:00:00.000Z', demo: true },
  { id: 'demo-review-2', providerId: 'demo-provider-greengrid', author: 'Demo customer B', rating: 4, comment: 'Demonstration review: responsive provider dashboard.', createdAt: '2026-02-03T10:00:00.000Z', demo: true },
  { id: 'demo-review-3', providerId: 'demo-provider-enugu-sun', author: 'Demo customer C', rating: 5, comment: 'Demonstration review: location coverage was easy to understand.', createdAt: '2026-02-10T10:00:00.000Z', demo: true },
  { id: 'demo-review-4', providerId: 'demo-provider-lagoon-ipp', author: 'Demo business', rating: 4, comment: 'Demonstration review: commercial requirements were listed clearly.', createdAt: '2026-02-14T10:00:00.000Z', demo: true },
  { id: 'demo-review-5', providerId: 'demo-provider-abuja-power', author: 'Demo customer D', rating: 5, comment: 'Demonstration review: useful service comparison.', createdAt: '2026-03-01T10:00:00.000Z', demo: true },
  { id: 'demo-review-6', providerId: 'demo-provider-ibadan-battery', author: 'Demo customer E', rating: 4, comment: 'Demonstration review: transparent demo listing.', createdAt: '2026-03-04T10:00:00.000Z', demo: true },
  { id: 'demo-review-7', providerId: 'demo-provider-kano-solar', author: 'Demo customer F', rating: 4, comment: 'Demonstration review: pending verification is clearly shown.', createdAt: '2026-03-08T10:00:00.000Z', demo: true },
];
