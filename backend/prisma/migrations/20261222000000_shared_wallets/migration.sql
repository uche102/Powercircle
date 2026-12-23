-- Additive shared-provider and consumer-owned wallet relationships.
-- Existing auth/storage schemas are not referenced. Legacy provider users are
-- detached from the six supported listings; no consumer or transaction is deleted.

CREATE TABLE "ProviderAccount" (
  "id" TEXT NOT NULL,
  "ownerEmail" TEXT NOT NULL,
  "ownerUserId" TEXT,
  "name" TEXT NOT NULL,
  "receivingPublicKey" TEXT NOT NULL,
  "network" TEXT NOT NULL DEFAULT 'testnet',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ProviderAccount_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ConsumerWallet" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "publicKey" TEXT NOT NULL,
  "network" TEXT NOT NULL DEFAULT 'testnet',
  "adapter" TEXT,
  "connected" BOOLEAN NOT NULL DEFAULT true,
  "verifiedAt" TIMESTAMP(3),
  "challengeNonce" TEXT,
  "challengeXdr" TEXT,
  "challengeExpiresAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ConsumerWallet_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "ProviderProfile" ALTER COLUMN "userId" DROP NOT NULL;
ALTER TABLE "ProviderProfile" ADD COLUMN "providerAccountId" TEXT;

CREATE UNIQUE INDEX "ProviderAccount_ownerEmail_key" ON "ProviderAccount"("ownerEmail");
CREATE UNIQUE INDEX "ProviderAccount_ownerUserId_key" ON "ProviderAccount"("ownerUserId");
CREATE UNIQUE INDEX "ProviderAccount_network_receivingPublicKey_key" ON "ProviderAccount"("network", "receivingPublicKey");
CREATE UNIQUE INDEX "ConsumerWallet_userId_network_publicKey_key" ON "ConsumerWallet"("userId", "network", "publicKey");
CREATE UNIQUE INDEX "ConsumerWallet_challengeNonce_key" ON "ConsumerWallet"("challengeNonce");
CREATE INDEX "ConsumerWallet_userId_connected_idx" ON "ConsumerWallet"("userId", "connected");
CREATE INDEX "ProviderProfile_providerAccountId_idx" ON "ProviderProfile"("providerAccountId");

ALTER TABLE "ProviderAccount"
  ADD CONSTRAINT "ProviderAccount_ownerUserId_fkey"
  FOREIGN KEY ("ownerUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ConsumerWallet"
  ADD CONSTRAINT "ConsumerWallet_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ProviderProfile"
  ADD CONSTRAINT "ProviderProfile_providerAccountId_fkey"
  FOREIGN KEY ("providerAccountId") REFERENCES "ProviderAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- The shared Testnet address is public and is only the platform's demo receiver.
-- It does not assert company affiliation, settlement, or electricity delivery.
INSERT INTO "ProviderAccount" ("id", "ownerEmail", "name", "receivingPublicKey", "network", "updatedAt")
VALUES (
  'powercircle-shared-provider',
  'nwakoruche192@gmail.com',
  'PowerCircle shared provider account',
  'GD2TT34PIOZN25CHPVA2JNU5UKHDTS2SA6T4K6KXJTLPCGBRX347JZB2',
  'testnet',
  CURRENT_TIMESTAMP
);

UPDATE "ProviderProfile"
SET "providerAccountId" = 'powercircle-shared-provider', "userId" = NULL
WHERE "id" IN (
  'provider-darway-coast-nigeria',
  'provider-gve-projects',
  'provider-husk-power-nigeria',
  'provider-powergen-renewable-energy-nigeria',
  'provider-prado-power',
  'provider-privida-power'
);

-- Bootstrap only reviewed marketplace listings. These are separate profile rows
-- owned by one account; no company user accounts, credentials, plans or transactions.
INSERT INTO "ProviderProfile" (
  "id", "userId", "providerAccountId", "name", "description", "category", "verification",
  "regulatoryNote", "residential", "commercial", "available", "stellarPublicKey",
  "createdAt", "updatedAt"
) VALUES
('provider-darway-coast-nigeria', NULL, 'powercircle-shared-provider', 'Darway Coast Nigeria Limited',
 'Publicly documented solar mini-grid projects in selected communities across Abia, Anambra, Bayelsa, Cross River, Imo, Lagos, Ogun and Rivers. PowerCircle has not onboarded this company or confirmed service availability or pricing.',
 'MINI_GRID', 'PENDING_VERIFICATION',
 'Not onboarded or verified by PowerCircle. Public company, IFC and project materials are not PowerCircle verification or partnership. Sources (accessed 2026-12-21): https://darwaycoast.com/our-services/our-projects/ (accessed 2026-12-21) | https://www.ifc.org/en/pressroom/2026/ifc-and-norfund-expand-energy-access-for-homes-and-businesses-in-underserved-commu (published 2026-04-29). Additional entity/source record: https://disclosures.ifc.org/project-detail/SII/51085/darway-dares (published 2025-10-01; updated 2026-07-31; accessed 2026-12-21).', true, true, false, NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
('provider-gve-projects', NULL, 'powercircle-shared-provider', 'GVE Projects Limited',
 'Publicly documented solar mini-grid and distributed renewable energy projects in selected Nigerian communities, including Plateau, Anambra, Niger, Akwa Ibom, Rivers and the FCT. PowerCircle has not onboarded this company or confirmed service availability or pricing.',
 'MINI_GRID', 'PENDING_VERIFICATION',
 'Not onboarded or verified by PowerCircle. Public company, IFC and NERC materials are not PowerCircle verification or partnership. Sources (accessed 2026-12-21): https://gve-group.com/projects/ | https://gve-group.com/shimankar-community-plateau-state-formally-welcomes-gve-solar-energy-solution/ (published 2020-12-03) | https://gve-group.com/it-takes-a-global-community-to-create-energy-access-for-all-the-positive-impact-on-humanity/ (published 2020-08-16) | https://nerc.gov.ng/need-help/services/licencees/ (regulatory records; accessed 2026-12-21).', true, true, false, NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
('provider-husk-power-nigeria', NULL, 'powercircle-shared-provider', 'Husk Power Energy Systems Nigeria Limited',
 'NERC documents Husk Power Energy Systems Nigeria Limited mini-grid sites at Gidan Buba, Kiguna and Igbabo in Nasarawa State. IFC also names Sabongida and Rukibi as sampled installed sites, but the reviewed excerpt does not unambiguously assign their states. PowerCircle has not onboarded this company or confirmed service availability or pricing.',
 'MINI_GRID', 'PENDING_VERIFICATION',
 'Not onboarded or verified by PowerCircle. NERC regulatory records and IFC project materials are not PowerCircle verification or partnership. Sources (accessed 2026-12-21): https://nerc.gov.ng/need-help/services/licencees/ (regulatory records) | https://disclosures.ifc.org/project-detail/ESRS/47529/husk-minigrids (published 2024-05-24; updated 2025-05-31) | https://www.ifc.org/en/pressroom/2025/ifc-and-canada-invest-in-husk-to-catalyze-solar-powered-economic-growth-in-rural-n (published 2025-05-13).', true, true, false, NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
('provider-powergen-renewable-energy-nigeria', NULL, 'powercircle-shared-provider', 'PowerGen Renewable Energy Nigeria Limited',
 'PowerGen''s official project pages document the Toto Community interconnected mini-grid and the CSS Farms solar installation in Nasarawa State. PowerCircle has not onboarded this company or confirmed service availability or pricing.',
 'MINI_GRID', 'PENDING_VERIFICATION',
 'Not onboarded or verified by PowerCircle. Public company project materials are not PowerCircle verification or partnership. The exact company name is documented in the Gold Standard project registry; this is not PowerCircle verification or partnership. Sources (accessed 2026-12-21): https://powergen-renewable-energy.com/pf/toto-project/ | https://powergen-renewable-energy.com/pf/css-farms/ | https://powergen-renewable-energy.com/mini-grid-project-of-the-year-2023/. Additional entity/source record: https://registry.goldstandard.org/projects/details/3852 (accessed 2026-12-21).', true, true, false, NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
('provider-prado-power', NULL, 'powercircle-shared-provider', 'Prado Power Limited',
 'IFC documents Prado Power''s hybrid solar mini-grid operations in Benue, Adamawa, Niger, Akwa Ibom and Ondo, serving off-grid and underserved communities and commercial and industrial clients. PowerCircle has not onboarded this company or confirmed service availability or pricing.',
 'MINI_GRID', 'PENDING_VERIFICATION',
 'Not onboarded or verified by PowerCircle. IFC regulatory/project disclosures are not PowerCircle verification or partnership. Sources (accessed 2026-12-21): https://disclosures.ifc.org/project-detail/ESRS/50862/prado_dares (published 2025-09-30; updated 2026-04-02) | https://www.ifc.org/en/pressroom/2026/ifc-and-norfund-expand-energy-access-for-homes-and-businesses-in-underserved-commu (published 2026-04-29). State-level locations do not name individual communities in the cited source.', true, true, false, NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
('provider-privida-power', NULL, 'powercircle-shared-provider', 'PriVida Power Limited',
 'PriVida''s official materials document completed hybrid solar mini-grids in Benue, Kogi, Plateau and Nasarawa and an ongoing Kogi project with named communities. PowerCircle has not onboarded this company or confirmed service availability or pricing.',
 'MINI_GRID', 'PENDING_VERIFICATION',
 'Not onboarded or verified by PowerCircle. Public company and IFC materials are not PowerCircle verification or partnership. Sources (accessed 2026-12-21): https://www.prividaenergy.com/news/off-grid-solar-projects/ (published 2026-02-25) | https://www.prividaenergy.com/news/expanding-reliable-energy-access-through-the-development-construction-and-commissioning-of-eleven-11-mini-grids/ (ongoing project notice; published 2026-02-25) | https://www.ifc.org/en/pressroom/2026/ifc-and-norfund-expand-energy-access-for-homes-and-businesses-in-underserved-commu (published 2026-04-29). Completed-project sources do not name every community.', true, true, false, NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT ("id") DO UPDATE SET
  "userId"=NULL, "providerAccountId"=EXCLUDED."providerAccountId", "name"=EXCLUDED."name",
  "description"=EXCLUDED."description", "category"=EXCLUDED."category", "verification"='PENDING_VERIFICATION',
  "regulatoryNote"=EXCLUDED."regulatoryNote", "residential"=EXCLUDED."residential", "commercial"=EXCLUDED."commercial",
  "available"=false, "stellarPublicKey"=NULL, "updatedAt"=CURRENT_TIMESTAMP;

UPDATE "ProviderProfile"
SET "headquartersState"='FCT', "headquartersCity"='Abuja',
    "headquartersSourceUrl"='https://disclosures.ifc.org/project-detail/ESRS/50862/prado_dares',
    "headquartersCheckedAt"=TIMESTAMP '2026-12-21 00:00:00'
WHERE "id"='provider-prado-power';

INSERT INTO "ElectricService" (
  "id", "providerId", "name", "description", "category", "requirements",
  "residential", "commercial", "available"
) VALUES
('service-darway-coast-nigeria-mini-grids','provider-darway-coast-nigeria','Documented solar mini-grid projects','Publicly documented project information only. No PowerCircle service, tariff, availability, or payment confirmation.','MINI_GRID','[]'::jsonb,true,true,false),
('service-gve-projects-mini-grids','provider-gve-projects','Documented solar mini-grid projects','Publicly documented project information only. No PowerCircle service, tariff, availability, or payment confirmation.','MINI_GRID','[]'::jsonb,true,true,false),
('service-husk-power-nigeria-mini-grids','provider-husk-power-nigeria','Documented solar mini-grid projects','Publicly documented project information only. No PowerCircle service, tariff, availability, or payment confirmation.','MINI_GRID','[]'::jsonb,true,true,false),
('service-powergen-css-farms-c-i','provider-powergen-renewable-energy-nigeria','CSS Farms captive solar installation','Publicly documented captive commercial and industrial solar installation in Nasarawa; not represented as mini-grid coverage. No PowerCircle service, tariff, availability, or payment confirmation.','COMMERCIAL_INDUSTRIAL','[]'::jsonb,false,true,false),
('service-powergen-renewable-energy-nigeria-mini-grids','provider-powergen-renewable-energy-nigeria','Toto Community interconnected mini-grid','Publicly documented Toto Community project in Nasarawa. CSS Farms is a separate captive commercial and industrial installation, not mini-grid coverage. No PowerCircle service, tariff, availability, or payment confirmation.','MINI_GRID','[]'::jsonb,true,true,false),
('service-prado-power-mini-grids','provider-prado-power','Documented solar mini-grid projects','Publicly documented project information only. No PowerCircle service, tariff, availability, or payment confirmation.','MINI_GRID','[]'::jsonb,true,true,false),
('service-privida-power-mini-grids','provider-privida-power','Documented solar mini-grid projects','Publicly documented project information only. No PowerCircle service, tariff, availability, or payment confirmation.','MINI_GRID','[]'::jsonb,true,true,false)
ON CONFLICT ("id") DO UPDATE SET
  "providerId"=EXCLUDED."providerId", "name"=EXCLUDED."name", "description"=EXCLUDED."description",
  "category"=EXCLUDED."category", "requirements"=EXCLUDED."requirements", "residential"=EXCLUDED."residential",
  "commercial"=EXCLUDED."commercial", "available"=false;

INSERT INTO "ProviderServiceArea" ("id","providerId","state","city") VALUES
('7452210b-d879-4667-a015-8a38d3fb7b22','provider-darway-coast-nigeria','Abia','Lokpaukwu, Umunneoche LGA'),
('daa68abe-5803-4de6-9e61-fddeed978f1f','provider-darway-coast-nigeria','Anambra','Nnewi, Nnewi North LGA'),
('fdeeb6c0-1d79-4167-9003-71760960278b','provider-darway-coast-nigeria','Anambra','Umuewelum, Anambra West LGA'),
('1ea25240-4eac-499c-ab40-d6eb1ad2ede3','provider-darway-coast-nigeria','Bayelsa','Toruebeni, Sagbama LGA'),
('085b678b-ab84-47b3-a070-81889f0b1b14','provider-darway-coast-nigeria','Cross River','Agbokim, Etung LGA'),
('df30c7dd-52fc-4a95-be52-76e9f6941aab','provider-darway-coast-nigeria','Imo','Amala, Ngor Okpala LGA'),
('9babc83d-fc22-4435-9878-ee78d36b88fe','provider-darway-coast-nigeria','Lagos','Oduade Market, Surulere'),
('5f91c778-514f-4b22-bd6e-3c8f73af87d3','provider-darway-coast-nigeria','Ogun','Ijoko Community'),
('d0f28571-fb6a-44b2-9453-9f0150c1c1b4','provider-darway-coast-nigeria','Rivers','Ele-Uma, Ahoada West LGA'),
('92d993f0-bae5-48b8-8256-8743ef3dec57','provider-darway-coast-nigeria','Rivers','Obite, Etche LGA'),
('6ba062f2-0753-4ea4-abd4-adbb7bd63e21','provider-gve-projects','Akwa Ibom','Akpabom'),
('e071a37f-af13-461f-9c51-0cb2fc1eaa10','provider-gve-projects','Anambra','Onono-Anam'),
('31d62d01-5955-46ca-9e51-c675ba2b695a','provider-gve-projects','FCT','Wuse Market, Wuse Zone 4'),
('65eeb951-2903-4289-9f2b-0a0996f8b3f3','provider-gve-projects','Niger','Bisanti'),
('9ed54f34-4a82-4040-a160-9be64d89609a','provider-gve-projects','Plateau','Shimankar Community, Shendam LGA'),
('7dc0a53d-2758-4ee1-91a6-b7afbcca60b4','provider-husk-power-nigeria','Nasarawa','Gidan Buba, Lafia'),
('25c72493-e9f7-439b-8008-71f0779ee287','provider-husk-power-nigeria','Nasarawa','Igbabo, Doma'),
('f891ccfd-1863-41ae-8242-5d07e10609d4','provider-husk-power-nigeria','Nasarawa','Kiguna, Lafia'),
('bf796082-52c1-4a04-8d40-76b5fd99c32a','provider-powergen-renewable-energy-nigeria','Nasarawa','CSS Farms'),
('10d9dc75-2683-4b3f-82fe-0e4945e246c8','provider-powergen-renewable-energy-nigeria','Nasarawa','Toto Community'),
('cc7a54c6-ae5a-434e-87fc-7f5db64e61ae','provider-prado-power','Adamawa','Community not specified in source'),
('077fd4ed-bcef-4bf9-ac14-cd9df88ad877','provider-prado-power','Akwa Ibom','Community not specified in source'),
('034a788f-1c52-4e54-8be8-bf5ea4418c68','provider-prado-power','Benue','Community not specified in source'),
('237a78d8-8726-47e6-a094-52ea23e9b3ba','provider-prado-power','Niger','Community not specified in source'),
('12fed162-5d5d-437e-b202-fd475e56b8e5','provider-prado-power','Ondo','Community not specified in source'),
('e8face46-ba11-4c02-99ba-3d5a87d97f33','provider-privida-power','Benue','Community not specified in source'),
('f7884015-07f6-4d6e-ac7f-1abd5973d6c2','provider-privida-power','Kogi','Abocho Ojogba'),
('a3212282-6bf2-4325-b9d5-20e364625ce6','provider-privida-power','Kogi','Emewe Efopa'),
('e8a9cab0-7b69-4f05-9507-da7f5f58fdbf','provider-privida-power','Kogi','Icheu'),
('706d2c74-1c3b-423e-b500-8ff133b3f5a2','provider-privida-power','Kogi','Ochi Ofago'),
('75835c0a-cde6-466e-8d43-5b320f95b5b7','provider-privida-power','Kogi','Offa'),
('d5c37faf-e586-4863-951c-6a5105f7bb80','provider-privida-power','Kogi','Ogene Ago'),
('40355e6a-45e6-4926-9fae-1c6506bc70f0','provider-privida-power','Kogi','Ojamapunu'),
('04487f1a-ac2e-4614-9050-240263d2c591','provider-privida-power','Kogi','Oji Ofa'),
('e1e6b19f-1bbd-422b-9758-b9d3cb317f15','provider-privida-power','Kogi','Ojo Agefu'),
('4e549399-8b86-496a-8c52-8db6486dad2e','provider-privida-power','Kogi','Okura Ofate'),
('3ddc5e61-35c2-43ff-8866-9c8a2276e819','provider-privida-power','Kogi','Onyakoji'),
('7341dce2-cbfe-4e68-a0ba-cc916a12336f','provider-privida-power','Nasarawa','Community not specified in source'),
('566361d0-8923-4e24-93b4-85845a3ba0ce','provider-privida-power','Plateau','Community not specified in source')
ON CONFLICT ("id") DO UPDATE SET "providerId"=EXCLUDED."providerId", "state"=EXCLUDED."state", "city"=EXCLUDED."city";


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
  FROM enriched
ON CONFLICT ("id") DO UPDATE SET
  "providerId"=EXCLUDED."providerId", "state"=EXCLUDED."state", "community"=EXCLUDED."community",
  "lga"=EXCLUDED."lga", "projectName"=EXCLUDED."projectName", "projectStatus"=EXCLUDED."projectStatus",
  "locationPrecision"=EXCLUDED."locationPrecision", "sourceUrl"=EXCLUDED."sourceUrl", "evidenceDate"=EXCLUDED."evidenceDate",
  "checkedAt"=EXCLUDED."checkedAt", "evidenceNote"=EXCLUDED."evidenceNote", "updatedAt"=CURRENT_TIMESTAMP;

-- The prior additive migration's legacy Testnet demonstration fixture is not
-- part of the fresh production seed. Remove only its exact synthetic rows;
-- no company listing, consumer, plan, payment, or transaction is deleted; the one
-- deliberately named synthetic demo User row is removed below.
DELETE FROM "PricingPlan" WHERE "id" = 'demo-plan-powercircle-testnet';
DELETE FROM "ElectricService" WHERE "id" = 'demo-service-powercircle-testnet';
DELETE FROM "VerificationRecord" WHERE "id" = 'demo-verification-powercircle-testnet';
DELETE FROM "AuditLog" WHERE "id" = 'demo-audit-powercircle-testnet';
DELETE FROM "ProviderProfile" WHERE "id" = 'demo-provider-powercircle-testnet' AND "testnetDemo" = true;
DELETE FROM "User" WHERE "id" = 'demo-user-powercircle-testnet' AND "email" = 'powercircle-testnet@demo.powercircle';

-- Verify fresh seed cardinalities and the shared-account relationship; fail closed on drift.
WITH counts AS (
 SELECT
  (SELECT COUNT(*) FROM "ProviderProfile" WHERE "id" IN ('provider-darway-coast-nigeria','provider-gve-projects','provider-husk-power-nigeria','provider-powergen-renewable-energy-nigeria','provider-prado-power','provider-privida-power')) AS providers,
  (SELECT COUNT(*) FROM "ElectricService" WHERE "providerId" IN ('provider-darway-coast-nigeria','provider-gve-projects','provider-husk-power-nigeria','provider-powergen-renewable-energy-nigeria','provider-prado-power','provider-privida-power')) AS services,
  (SELECT COUNT(*) FROM "ProviderServiceArea" WHERE "providerId" IN ('provider-darway-coast-nigeria','provider-gve-projects','provider-husk-power-nigeria','provider-powergen-renewable-energy-nigeria','provider-prado-power','provider-privida-power')) AS areas,
  (SELECT COUNT(*) FROM "ProviderProfile" WHERE "providerAccountId"='powercircle-shared-provider') AS linked
)
SELECT 1 / CASE WHEN providers=6 AND services=7 AND areas=39 AND linked=6 THEN 1 ELSE 0 END AS "freshProviderSeedCheck" FROM counts;

SELECT 1 / CASE WHEN COUNT(*)=0 THEN 1 ELSE 0 END AS "noDemoSeedCheck"
FROM "User" WHERE "email" LIKE '%@demo.powercircle'
UNION ALL SELECT 1 / CASE WHEN COUNT(*)=0 THEN 1 ELSE 0 END
FROM "ProviderProfile" WHERE "id" LIKE 'demo-%';
