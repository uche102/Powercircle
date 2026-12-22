-- Applied after the existing PowerCircle baseline schema.
-- Existing payments intentionally remain unquoted: no NGN rate, quote ID, or
-- conversion result is invented during this migration.
CREATE TABLE "PaymentQuote" (
  "quoteId" TEXT NOT NULL,
  "requestId" TEXT NOT NULL,
  "planId" TEXT NOT NULL,
  "planName" TEXT NOT NULL,
  "consumerId" TEXT NOT NULL,
  "consumerProfileId" TEXT NOT NULL,
  "providerId" TEXT NOT NULL,
  "source" TEXT NOT NULL,
  "destination" TEXT NOT NULL,
  "amountNGN" INTEGER NOT NULL,
  "ngnPerXlm" TEXT NOT NULL,
  "amountXlm" TEXT NOT NULL,
  "networkFee" TEXT NOT NULL,
  "networkFeeStroops" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "PaymentQuote_pkey" PRIMARY KEY ("quoteId")
);

ALTER TABLE "Payment"
  ADD COLUMN "stellarQuoteId" TEXT,
  ADD COLUMN "stellarQuoteCreatedAt" TIMESTAMP(3),
  ADD COLUMN "stellarQuoteExpiresAt" TIMESTAMP(3),
  ADD COLUMN "stellarNgNPerXlm" TEXT,
  ADD COLUMN "stellarQuotedXlm" TEXT,
  ADD COLUMN "stellarActualXlm" TEXT,
  ADD COLUMN "stellarNetworkFee" TEXT,
  ADD COLUMN "stellarNetworkFeeStroops" TEXT;

CREATE UNIQUE INDEX "Payment_stellarQuoteId_key" ON "Payment"("stellarQuoteId");
CREATE INDEX "PaymentQuote_requestId_consumerId_idx" ON "PaymentQuote"("requestId", "consumerId");
CREATE INDEX "PaymentQuote_expiresAt_idx" ON "PaymentQuote"("expiresAt");
