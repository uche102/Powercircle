# Real-company provider replacement

Date: 2026-12-21
Target: Supabase project `ngvkliswentffqgngtxr` only
Scope: the six provider profiles that previously used the fictional `demo-provider-*` listing IDs.

## Replacement inventory

All six profiles now have `available = false`, `verification = PENDING_VERIFICATION`, and `stellarPublicKey = NULL`. They are presented as **Not yet onboarded** and **Not verified by PowerCircle**. No company, project, IFC, Norfund, or NERC material is represented as PowerCircle onboarding, verification, or partnership.

| Provider ID | Company | Documented service-area rows | Services |
|---|---|---:|---:|
| `provider-darway-coast-nigeria` | Darway Coast Nigeria Limited | 10 | 1 mini-grid service |
| `provider-gve-projects` | GVE Projects Limited | 5 | 1 mini-grid service |
| `provider-prado-power` | Prado Power Limited | 5 | 1 mini-grid service |
| `provider-privida-power` | PriVida Power Limited | 14 | 1 mini-grid service |
| `provider-husk-power-nigeria` | Husk Power Energy Systems Nigeria Limited | 3 | 1 mini-grid service |
| `provider-powergen-renewable-energy-nigeria` | PowerGen Renewable Energy Nigeria Limited | 2 | 2 services: Toto mini-grid and CSS Farms C&I |

## Documented locations and public sources

These are documented project locations, not confirmed PowerCircle service coverage. Where a source gives only a state, the stored location label says `Community not specified in source`; no city or LGA was inferred. All source URLs below were accessed on 2026-12-21.

### Darway Coast Nigeria Limited

- Locations: Abia — Lokpaukwu, Umunneoche LGA; Anambra — Umuewelum, Anambra West LGA and Nnewi, Nnewi North LGA; Bayelsa — Toruebeni, Sagbama LGA; Cross River — Agbokim, Etung LGA; Imo — Amala, Ngor Okpala LGA; Lagos — Oduade Market, Surulere; Ogun — Ijoko Community; Rivers — Obite, Etche LGA and Ele-Uma, Ahoada West LGA.
- Project source: https://darwaycoast.com/our-services/our-projects/ (no publication date visible).
- IFC investment information confirming the requested legal name: https://disclosures.ifc.org/project-detail/SII/51085/darway-dares (published 2025-10-01; updated 2026-07-31). Proposed financing is not current coverage or PowerCircle partnership.
- DARES announcement: https://www.ifc.org/en/pressroom/2026/ifc-and-norfund-expand-energy-access-for-homes-and-businesses-in-underserved-commu (published 2026-04-29). This is not PowerCircle partnership or verification.

### GVE Projects Limited

- Locations: Akwa Ibom — Akpabom; Anambra — Onono-Anam; FCT — Wuse Market, Wuse Zone 4; Niger — Bisanti; Plateau — Shimankar Community, Shendam LGA. Egbeke is not assigned to a state because the reviewed source does not establish that relationship.
- Project portfolio: https://gve-group.com/projects/ (includes completed, ongoing, and historical project wording; not proof of current coverage).
- Shimankar project: https://gve-group.com/shimankar-community-plateau-state-formally-welcomes-gve-solar-energy-solution/ (published 2020-12-03).
- Project impact article: https://gve-group.com/it-takes-a-global-community-to-create-energy-access-for-all-the-positive-impact-on-humanity/ (published 2020-08-16).
- NERC licencee records: https://nerc.gov.ng/need-help/services/licencees/ (regulatory records, not PowerCircle verification).

### Prado Power Limited

- Locations: Benue, Adamawa, Niger, Akwa Ibom, and Ondo; the cited IFC source does not name the individual communities, so those rows are explicitly marked unspecified.
- IFC ESRS: https://disclosures.ifc.org/project-detail/ESRS/50862/prado_dares (published 2025-09-30; updated 2026-04-02).
- DARES announcement: https://www.ifc.org/en/pressroom/2026/ifc-and-norfund-expand-energy-access-for-homes-and-businesses-in-underserved-commu (published 2026-04-29).

### PriVida Power Limited

- Locations: Benue, Plateau, and Nasarawa — community not specified in the completed-project source; Kogi — Abocho Ojogba, Emewe Efopa, Icheu, Ochi Ofago, Offa, Ogene Ago, Ojamapunu, Oji Ofa, Ojo Agefu, Okura Ofate, and Onyakoji.
- Completed-project overview: https://www.prividaenergy.com/news/off-grid-solar-projects/ (published 2026-02-25).
- Ongoing eleven-grid Kogi notice: https://www.prividaenergy.com/news/expanding-reliable-energy-access-through-the-development-construction-and-commissioning-of-eleven-11-mini-grids/ (published 2026-02-25). The notice describes an ongoing project and scheduled commissioning; it is not represented as proof of completed current coverage.
- DARES announcement: https://www.ifc.org/en/pressroom/2026/ifc-and-norfund-expand-energy-access-for-homes-and-businesses-in-underserved-commu (published 2026-04-29).

### Husk Power Energy Systems Nigeria Limited

- Locations with an explicit state in the reviewed NERC rows: Nasarawa — Gidan Buba, Lafia; Igbabo, Doma; Kiguna, Lafia. IFC also names Sabongida and Rukibi as sampled installed sites, but the reviewed excerpt does not unambiguously assign their states, so they are not used as state coverage.
- IFC ESRS: https://disclosures.ifc.org/project-detail/ESRS/47529/husk-minigrids (published 2024-05-24; updated 2025-05-31).
- IFC/Canada announcement: https://www.ifc.org/en/pressroom/2025/ifc-and-canada-invest-in-husk-to-catalyze-solar-powered-economic-growth-in-rural-n (published 2025-05-13).
- NERC licencee records: https://nerc.gov.ng/need-help/services/licencees/ (regulatory records, not PowerCircle verification).

### PowerGen Renewable Energy Nigeria Limited

- Locations: Nasarawa — Toto Community and CSS Farms.
- Toto project: https://powergen-renewable-energy.com/pf/toto-project/.
- CSS Farms project: https://powergen-renewable-energy.com/pf/css-farms/.
- Project award page: https://powergen-renewable-energy.com/mini-grid-project-of-the-year-2023/.
- Gold Standard project registry confirming the exact company name: https://registry.goldstandard.org/projects/details/3852 (accessed 2026-12-21).
- CSS Farms is stored as a separate captive commercial/industrial service, not as mini-grid coverage. Public project/registry information is not PowerCircle verification or partnership.

## Services created

Every service is `available = false` and has no purchasable plan.

| Service ID | Provider | Category |
|---|---|---|
| `service-darway-coast-nigeria-mini-grids` | Darway Coast | `MINI_GRID` |
| `service-gve-projects-mini-grids` | GVE | `MINI_GRID` |
| `service-prado-power-mini-grids` | Prado | `MINI_GRID` |
| `service-privida-power-mini-grids` | PriVida | `MINI_GRID` |
| `service-husk-power-nigeria-mini-grids` | Husk | `MINI_GRID` |
| `service-powergen-renewable-energy-nigeria-mini-grids` | PowerGen — Toto | `MINI_GRID` |
| `service-powergen-css-farms-c-i` | PowerGen — CSS Farms | `COMMERCIAL_INDUSTRIAL` |

## Old records removed or deactivated

- Replaced the six old provider profile IDs (`demo-provider-greengrid`, `demo-provider-enugu-sun`, `demo-provider-lagoon-ipp`, `demo-provider-abuja-power`, `demo-provider-ibadan-battery`, and `demo-provider-kano-solar`) with the six new IDs above. The profiles were updated and disabled, not represented as onboarded.
- Deleted the six old `demo-service-*` service rows and their 17 old `ProviderServiceArea` rows; created the seven services and 39 sourced location rows listed above.
- Deleted the seven old `demo-plan-*` pricing rows. No replacement prices were created.
- Deleted the six old `demo-verification-*` verification records and seven `demo-review-*` reviews from the target Supabase project.
- Retained the six legacy provider `User` rows for relation integrity and renamed them to the requested company names. Their legacy demo IDs/emails are retained only as relation artifacts, not as contact details or credentials. Their empty password hashes were not replaced with invented credentials.
- No old dependent connection request, subscription, payment, or quote rows existed at the guarded transaction; none were created by the replacement.

The zero-database in-memory demo remains a separate, explicitly labeled fictional fixture (`backend/src/lib/demo-data.ts`). It is not used to seed or represent the Supabase real-company listings.

## Pricing, review, and payment behavior

- Marketplace cards and provider details show **Contact provider for pricing** when no plan exists. No tariff, subscription price, capacity, customer count, phone number, email address, wallet address, partnership, or purchasable plan was invented.
- Request creation already requires an available, platform-verified provider and a selected plan.
- Request responses use the selected plan's positive-price status and a valid configured receiving wallet; demo and PostgreSQL fallback metadata follow the same rules.
- Request-linked quote/payment preparation now re-checks provider onboarding/verification, a positive stored plan price, and the configured receiving wallet.
- Direct payment initiation requires an onboarded/verified provider, at least one confirmed positive plan price, and a valid configured receiving wallet. The UI and backend block unpriced or unonboarded providers.
- Existing request/payment metadata lets request cards hide payment controls when current prerequisites are missing. Historical payment reconciliation remains available so existing payment history is not erased or blocked.
- Reviews are restricted to onboarded, platform-verified providers; the review form is hidden for the six unonboarded listings. Providers, reviews, and verification history created in the in-memory demo inherit fictional-demo labels.

## Integrity and readback

Final target-project counts:

| Table | Rows |
|---|---:|
| `ProviderProfile` | 6 |
| `User` | 7 |
| `ConsumerProfile` | 1 |
| `ProviderServiceArea` | 39 |
| `ElectricService` | 7 |
| `PricingPlan` | 0 |
| `VerificationRecord` | 0 |
| `CustomerReview` | 0 |
| `Complaint` | 0 |
| `ConnectionRequest` | 0 |
| `Subscription` | 0 |
| `Payment` | 0 |
| `PaymentQuote` | 0 |
| `StellarTransaction` | 0 |
| `SorobanPayment` | 0 |
| `SorobanInvocation` | 0 |
| `AuditLog` | 1 |

- All six provider profiles join to exactly one retained provider user; the unrelated consumer profile remains present.
- Orphan checks returned zero for provider areas, services, plans, verification records, reviews, requests, subscriptions, payments, quotes, and provider-user joins.
- Checks for old provider/service/plan/review/verification/request/subscription/payment/quote IDs returned zero.
- Migration history remains two finished, non-rolled-back rows: `20261220000000_init` checksum `e33b6651ed1a31b2d02a607c84e246e2d7fb6512130071d9708fd03a4ef269cb`; `20261221000000_add_ngn_quotes` checksum `615f78f6e4c5750f45e89c10aec6a63f85cb995d2a1c1ce82d2f46195d00dbd3`.
- No schema or migration-history changes were made.

## Source limitations requiring follow-up

- **Prado:** the cited source gives states but not every individual community; only state-level locations are recorded.
- **PriVida:** the completed portfolio does not name every community in Benue, Plateau, or Nasarawa, and the Kogi notice is ongoing rather than proof of completed current coverage.
- **GVE and Husk:** the sources contain historical, ongoing, project-specific, and regulatory information; they do not establish current state-wide coverage or PowerCircle verification. Husk’s IFC excerpt does not unambiguously assign Sabongida or Rukibi to a state, so those sites were not used for state coverage.
- No provider has been represented as partnered with PowerCircle.

## Validation performed

- Backend: 11 test files, 88 tests passed.
- Frontend: 5 test files, 37 tests passed.
- Backend and frontend `tsc --noEmit` typechecks passed.
- Root `npm run build` passed, including the frontend Vite production build.
- `git diff --check` passed.

The UI source registry is `frontend/src/lib/publicProviderSources.ts`; provider details render the same source URLs, dates, and caveats.
