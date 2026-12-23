-- Optional provider-entered contact number and request-scoped in-app messages.
-- No phone numbers or chat messages are seeded.
ALTER TABLE "ProviderProfile"
  ADD COLUMN "contactPhone" TEXT;

CREATE TABLE "ConnectionMessage" (
  "id" TEXT NOT NULL,
  "requestId" TEXT NOT NULL,
  "senderUserId" TEXT NOT NULL,
  "body" VARCHAR(2000) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ConnectionMessage_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ConnectionMessage_requestId_createdAt_idx"
  ON "ConnectionMessage"("requestId", "createdAt");

ALTER TABLE "ConnectionMessage"
  ADD CONSTRAINT "ConnectionMessage_requestId_fkey"
  FOREIGN KEY ("requestId") REFERENCES "ConnectionRequest"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ConnectionMessage"
  ADD CONSTRAINT "ConnectionMessage_senderUserId_fkey"
  FOREIGN KEY ("senderUserId") REFERENCES "User"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
