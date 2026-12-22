-- Separate public project evidence from declared request coverage.
-- Existing provider, service, plan, request and payment records are retained.
CREATE TYPE "ProjectStatus" AS ENUM (
  'DOCUMENTED',
  'OPERATIONAL',
  'COMPLETED',
  'ONGOING',
  'UNDER_CONSTRUCTION',
  'PLANNED',
  'REGULATORY_RECORDED'
);

CREATE TYPE "LocationPrecision" AS ENUM ('STATE', 'LGA', 'COMMUNITY');

ALTER TABLE "ProviderProfile"
  ADD COLUMN "testnetDemo" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "stellarNetwork" TEXT NOT NULL DEFAULT 'testnet',
  ADD COLUMN "stellarWalletVerified" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "stellarWalletCheckedAt" TIMESTAMP(3),
  ADD COLUMN "headquartersState" TEXT,
  ADD COLUMN "headquartersCity" TEXT,
  ADD COLUMN "headquartersAddress" TEXT,
  ADD COLUMN "headquartersSourceUrl" TEXT,
  ADD COLUMN "headquartersCheckedAt" TIMESTAMP(3);

CREATE TABLE "ProviderProjectEvidence" (
  "id" TEXT NOT NULL,
  "providerId" TEXT NOT NULL,
  "state" TEXT NOT NULL,
  "community" TEXT,
  "lga" TEXT,
  "projectName" TEXT,
  "projectStatus" "ProjectStatus" NOT NULL DEFAULT 'DOCUMENTED',
  "locationPrecision" "LocationPrecision" NOT NULL DEFAULT 'COMMUNITY',
  "sourceUrl" TEXT,
  "evidenceDate" TIMESTAMP(3),
  "checkedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "evidenceNote" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "ProviderProjectEvidence_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ProviderProjectEvidence_providerId_state_idx"
  ON "ProviderProjectEvidence"("providerId", "state");

ALTER TABLE "ProviderProjectEvidence"
  ADD CONSTRAINT "ProviderProjectEvidence_providerId_fkey"
  FOREIGN KEY ("providerId") REFERENCES "ProviderProfile"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

-- Direct plan payments use the same quote table without a connection request.
ALTER TABLE "PaymentQuote"
  ALTER COLUMN "requestId" DROP NOT NULL,
  ADD COLUMN "paymentType" TEXT NOT NULL DEFAULT 'request';

-- Copy only the six reviewed real-company location rows into evidence. Keep
-- the legacy request-coverage rows intact, evidence is additive and cannot by
-- itself authorize a request.
WITH source_rows AS (
  SELECT s.id, s."providerId", s.state, s.city, p.name AS provider_name
  FROM "ProviderServiceArea" s
  JOIN "ProviderProfile" p ON p.id = s."providerId"
  WHERE p.id IN (
    'provider-darway-coast-nigeria',
    'provider-gve-projects',
    'provider-prado-power',
    'provider-privida-power',
    'provider-husk-power-nigeria',
    'provider-powergen-renewable-energy-nigeria'
  )
), parsed AS (
  SELECT
    source_rows.*,
    CASE
      WHEN city IN ('Community not specified in source', 'CSS Farms') THEN NULL
      WHEN city LIKE '%, % LGA' THEN split_part(city, ', ', 1)
      WHEN city IN ('Gidan Buba, Lafia', 'Kiguna, Lafia', 'Igbabo, Doma', 'Oduade Market, Surulere')
        THEN split_part(city, ', ', 1)
      ELSE city
    END AS community,
    CASE
      WHEN city IN ('Community not specified in source', 'CSS Farms') THEN NULL
      WHEN city LIKE '%, % LGA' THEN regexp_replace(split_part(city, ', ', 2), ' LGA$', '')
      WHEN city IN ('Gidan Buba, Lafia', 'Kiguna, Lafia') THEN 'Lafia'
      WHEN city = 'Igbabo, Doma' THEN 'Doma'
      WHEN city = 'Oduade Market, Surulere' THEN 'Surulere'
      ELSE NULL
    END AS lga
  FROM source_rows
), enriched AS (
  SELECT
    parsed.*,
    CASE
      -- Do not turn a company portfolio page into proof of current operation.
      WHEN "providerId" = 'provider-darway-coast-nigeria' THEN 'DOCUMENTED'
      WHEN "providerId" = 'provider-gve-projects' AND city = 'Wuse Market, Wuse Zone 4' THEN 'REGULATORY_RECORDED'
      WHEN "providerId" = 'provider-gve-projects' AND city = 'Shimankar Community, Shendam LGA' THEN 'COMPLETED'
      WHEN "providerId" = 'provider-gve-projects' THEN 'DOCUMENTED'
      -- IFC reports operating and constructing grids across these states but
      -- does not allocate each status to each state-level row.
      WHEN "providerId" = 'provider-prado-power' THEN 'DOCUMENTED'
      WHEN "providerId" = 'provider-privida-power' AND state = 'Kogi' THEN 'ONGOING'
      WHEN "providerId" = 'provider-privida-power' THEN 'COMPLETED'
      WHEN "providerId" = 'provider-husk-power-nigeria' THEN 'REGULATORY_RECORDED'
      -- Commission dates are historical evidence, not current coverage.
      WHEN "providerId" = 'provider-powergen-renewable-energy-nigeria' THEN 'COMPLETED'
      ELSE 'DOCUMENTED'
    END AS project_status,
    CASE
      WHEN "providerId" = 'provider-darway-coast-nigeria' THEN 'https://darwaycoast.com/our-services/our-projects/'
      WHEN "providerId" = 'provider-gve-projects' AND city = 'Shimankar Community, Shendam LGA'
        THEN 'https://gve-group.com/shimankar-community-plateau-state-formally-welcomes-gve-solar-energy-solution/'
      WHEN "providerId" = 'provider-gve-projects' AND city IN ('Akpabom', 'Onono-Anam', 'Bisanti')
        THEN 'https://gve-group.com/it-takes-a-global-community-to-create-energy-access-for-all-the-positive-impact-on-humanity/'
      WHEN "providerId" = 'provider-gve-projects' AND city = 'Wuse Market, Wuse Zone 4'
        THEN 'https://nerc.gov.ng/need-help/services/licencees/'
      WHEN "providerId" = 'provider-gve-projects' THEN 'https://gve-group.com/projects/'
      WHEN "providerId" = 'provider-prado-power' THEN 'https://disclosures.ifc.org/project-detail/ESRS/50862/prado_dares'
      WHEN "providerId" = 'provider-privida-power' AND state = 'Kogi'
        THEN 'https://www.prividaenergy.com/news/expanding-reliable-energy-access-through-the-development-construction-and-commissioning-of-eleven-11-mini-grids/'
      WHEN "providerId" = 'provider-privida-power' THEN 'https://www.prividaenergy.com/news/off-grid-solar-projects/'
      WHEN "providerId" = 'provider-husk-power-nigeria'
        THEN 'https://nerc.gov.ng/need-help/services/licencees/'
      WHEN "providerId" = 'provider-powergen-renewable-energy-nigeria' AND city = 'Toto Community'
        THEN 'https://powergen-renewable-energy.com/pf/toto-project/'
      WHEN "providerId" = 'provider-powergen-renewable-energy-nigeria' THEN 'https://powergen-renewable-energy.com/pf/css-farms/'
      ELSE NULL
    END AS source_url,
    CASE
      WHEN "providerId" = 'provider-gve-projects' AND city = 'Shimankar Community, Shendam LGA' THEN TIMESTAMP '2020-12-03 00:00:00'
      WHEN "providerId" = 'provider-gve-projects' AND city IN ('Akpabom', 'Onono-Anam', 'Bisanti') THEN TIMESTAMP '2020-08-16 00:00:00'
      WHEN "providerId" = 'provider-gve-projects' AND city = 'Wuse Market, Wuse Zone 4' THEN TIMESTAMP '2020-06-09 00:00:00'
      WHEN "providerId" = 'provider-husk-power-nigeria' THEN TIMESTAMP '2022-01-21 00:00:00'
      WHEN "providerId" = 'provider-prado-power' THEN TIMESTAMP '2025-09-30 00:00:00'
      WHEN "providerId" = 'provider-privida-power' THEN TIMESTAMP '2026-02-25 00:00:00'
      ELSE NULL
    END AS published_at,
    CASE
      WHEN "providerId" = 'provider-darway-coast-nigeria'
        THEN 'Company project page, row-level site/LGA evidence only. No state-wide or current PowerCircle coverage is inferred.'
      WHEN "providerId" = 'provider-gve-projects' AND city = 'Wuse Market, Wuse Zone 4'
        THEN 'NERC minigrid 2020-2021 row names Wuse Market, Wuse Zone 4, Abuja. GVE also labels the project ongoing. This is historical regulatory/ongoing evidence, not current coverage.'
      WHEN "providerId" = 'provider-gve-projects' AND city = 'Shimankar Community, Shendam LGA'
        THEN 'December 2020 commissioning report: 234 kW PV, 236 kWh lithium storage and 100 kVA diesel backup under NEP, historical project evidence only.'
      WHEN "providerId" = 'provider-gve-projects' AND city IN ('Akpabom', 'Onono-Anam', 'Bisanti')
        THEN 'August 2020 historical impact article, not proof of current operation or coverage.'
      WHEN "providerId" = 'provider-gve-projects'
        THEN 'Company portfolio wording distinguishes completed and ongoing projects. This row does not establish current coverage.'
      WHEN "providerId" = 'provider-prado-power'
        THEN 'IFC ESRS updated 2026-04-02 reports 10 operating mini-grids/0.7 MW across five states and six under construction/1.8 MW in Benue, Niger and Adamawa. Exact per-state status is not allocated here. Abuja headquarters is entity metadata only.'
      WHEN "providerId" = 'provider-privida-power' AND state = 'Kogi'
        THEN 'Ongoing eleven-grid notice dated 2026-02-25, scheduled Q1 2026 commissioning is not operational proof.'
      WHEN "providerId" = 'provider-privida-power'
        THEN 'Completed-project portfolio dated 2026-02-25, community precision is limited to the source and this is not current coverage.'
      WHEN "providerId" = 'provider-husk-power-nigeria'
        THEN 'NERC Q1 2022 registration table, historical regulatory record, not current operation. Sabongida/Rukibi state assignments are not inferred.'
      WHEN "providerId" = 'provider-powergen-renewable-energy-nigeria' AND city = 'Toto Community'
        THEN 'PowerGen page: 352.24 kWp/972 kWh BESS, commissioned 11/2023. Gold Standard GS11936 separately reports 350 kWp/700 kWh and 500 kVA diesel backup, values are preserved as source-specific, not merged.'
      WHEN "providerId" = 'provider-powergen-renewable-energy-nigeria'
        THEN 'CSS Farms is captive C&I: 527.04 kWp/387 kWh BESS, commissioned 05/2025, not mini-grid coverage.'
      ELSE 'Public project evidence only.'
    END AS note
  FROM parsed
)
INSERT INTO "ProviderProjectEvidence" (
    "id", "providerId", "state", "community", "lga", "projectName",
    "projectStatus", "locationPrecision", "sourceUrl", "evidenceDate", "checkedAt",
    "evidenceNote", "createdAt", "updatedAt"
  )
  SELECT
    'evidence-' || id,
    "providerId",
    state,
    community,
    lga,
    CASE
      WHEN city = 'CSS Farms' THEN 'CSS Farms Solar Installation (captive C&I)'
      WHEN city = 'Toto Community' THEN 'Toto Community Mini Grid Project'
      WHEN community IS NOT NULL THEN community
      ELSE provider_name || ' — ' || state || ' state-level project record'
    END,
    project_status::"ProjectStatus",
    CASE
      WHEN community IS NULL AND lga IS NULL THEN 'STATE'
      WHEN community IS NULL THEN 'LGA'
      ELSE 'COMMUNITY'
    END::"LocationPrecision",
    source_url,
    published_at,
    TIMESTAMP '2026-12-21 00:00:00',
    note || CASE WHEN city = 'Community not specified in source'
      THEN ' Community and LGA are not specified in the source.' ELSE '' END,
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP
  FROM enriched;

-- Fail rather than silently dropping a reviewed legacy location if the target
-- data does not match the additive mapping. A mismatch makes the denominator
-- zero, aborting the migration. A match returns one and allows it to continue.
-- Existing coverage rows are not deleted or rewritten by this migration.
WITH legacy AS (
  SELECT COUNT(*) AS count
  FROM "ProviderServiceArea" s
  JOIN "ProviderProfile" p ON p.id = s."providerId"
  WHERE p.id IN (
    'provider-darway-coast-nigeria', 'provider-gve-projects', 'provider-prado-power',
    'provider-privida-power', 'provider-husk-power-nigeria', 'provider-powergen-renewable-energy-nigeria'
  )
), mapped AS (
  SELECT COUNT(*) AS count
  FROM "ProviderProjectEvidence" e
  JOIN "ProviderServiceArea" s
    ON e.id = 'evidence-' || s.id
    AND e."providerId" = s."providerId"
    AND e.state = s.state
  JOIN "ProviderProfile" p ON p.id = s."providerId"
  WHERE p.id IN (
    'provider-darway-coast-nigeria', 'provider-gve-projects', 'provider-prado-power',
    'provider-privida-power', 'provider-husk-power-nigeria', 'provider-powergen-renewable-energy-nigeria'
  )
)
SELECT 1 / (CASE WHEN legacy.count = mapped.count THEN 1 ELSE 0 END) AS "providerEvidenceFidelityCheck"
FROM legacy, mapped;

-- Headquarters is entity metadata, never a project/service location. Only the
-- IFC-reviewed Prado record is populated, unknown headquarters remain null.
UPDATE "ProviderProfile"
SET "headquartersState" = 'FCT',
    "headquartersCity" = 'Abuja',
    "headquartersSourceUrl" = 'https://disclosures.ifc.org/project-detail/ESRS/50862/prado_dares',
    "headquartersCheckedAt" = TIMESTAMP '2026-12-21 00:00:00'
WHERE "id" = 'provider-prado-power';

-- A separate platform-owned demonstration provider. Its wallet is deliberately
-- NULL here, an authorized administrator must register and validate it before
-- any chain payment can be prepared. No real-company wallet is assigned.
INSERT INTO "User" ("id", "name", "email", "passwordHash", "role", "createdAt")
VALUES (
  'demo-user-powercircle-testnet',
  'PowerCircle Testnet Demonstration Provider',
  'powercircle-testnet@demo.powercircle',
  '',
  'PROVIDER',
  CURRENT_TIMESTAMP
);

INSERT INTO "ProviderProfile" (
  "id", "userId", "name", "description", "category", "verification", "regulatoryNote",
  "residential", "commercial", "available", "stellarPublicKey", "testnetDemo", "createdAt", "updatedAt"
) VALUES (
  'demo-provider-powercircle-testnet',
  'demo-user-powercircle-testnet',
  'PowerCircle Testnet Demonstration Provider',
  'Platform-owned Stellar Testnet payment demonstration only. Not a real electricity company, partner, or electricity delivery service.',
  'SOLAR',
  'VERIFIED_PLATFORM',
  'Platform-owned demonstration only. Wallet registration requires authorized setup, this is not regulatory licensing or independent verification.',
  false,
  false,
  true,
  NULL,
  true,
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
);

INSERT INTO "ElectricService" (
  "id", "providerId", "name", "description", "category", "requirements",
  "residential", "commercial", "available"
) VALUES (
  'demo-service-powercircle-testnet',
  'demo-provider-powercircle-testnet',
  'Testnet payment demonstration (no electricity service)',
  'Simulated Testnet XLM payment workflow with an illustrative NGN reference price. No physical electricity service is offered.',
  'SOLAR',
  '[]'::jsonb,
  false,
  false,
  true
);

INSERT INTO "PricingPlan" (
  "id", "serviceId", "name", "priceNGN", "unit", "billing", "description"
) VALUES (
  'demo-plan-powercircle-testnet',
  'demo-service-powercircle-testnet',
  'Testnet-only XLM demonstration plan',
  5000,
  'per demonstration',
  'One-time',
  'Illustrative NGN reference for the backend demonstration quote. Testnet XLM is not NGN settlement and no electricity is delivered.'
);

INSERT INTO "VerificationRecord" (
  "id", "providerId", "status", "note", "documents", "createdAt", "updatedAt"
) VALUES (
  'demo-verification-powercircle-testnet',
  'demo-provider-powercircle-testnet',
  'VERIFIED_PLATFORM',
  'Platform-owned Testnet demonstration configuration only, not regulatory licensing or independent verification.',
  '[{"name":"Platform-owned Testnet demonstration configuration","type":"testnet-demo"}]'::jsonb,
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
);

INSERT INTO "AuditLog" ("id", "actorId", "action", "detail", "createdAt")
VALUES (
  'demo-audit-powercircle-testnet',
  'demo-user-powercircle-testnet',
  'provider.demo_seeded',
  'Platform-owned Testnet demonstration seeded, receiving wallet is not configured.',
  CURRENT_TIMESTAMP
);
