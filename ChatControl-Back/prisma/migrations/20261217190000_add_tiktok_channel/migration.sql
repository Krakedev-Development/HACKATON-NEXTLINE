-- CreateEnum
DO $$ BEGIN
    CREATE TYPE "ChannelType" AS ENUM ('WHATSAPP', 'TIKTOK');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- AlterTable Organization
ALTER TABLE "Organization"
  ADD COLUMN IF NOT EXISTS "tiktokBusinessId" TEXT,
  ADD COLUMN IF NOT EXISTS "tiktokHandle" TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS "Organization_tiktokBusinessId_key" ON "Organization"("tiktokBusinessId");

-- AlterTable OrganizationCredentials
ALTER TABLE "OrganizationCredentials"
  ADD COLUMN IF NOT EXISTS "tiktokClientKeyEnc" TEXT,
  ADD COLUMN IF NOT EXISTS "tiktokClientSecretEnc" TEXT,
  ADD COLUMN IF NOT EXISTS "tiktokAccessTokenEnc" TEXT,
  ADD COLUMN IF NOT EXISTS "tiktokRefreshTokenEnc" TEXT,
  ADD COLUMN IF NOT EXISTS "tiktokTokenExpiresAt" TIMESTAMP(3);

-- AlterTable Contact
ALTER TABLE "Contact"
  ADD COLUMN IF NOT EXISTS "channel" "ChannelType" NOT NULL DEFAULT 'WHATSAPP',
  ADD COLUMN IF NOT EXISTS "externalHandle" TEXT;

-- AlterTable Conversation
ALTER TABLE "Conversation"
  ADD COLUMN IF NOT EXISTS "channel" "ChannelType" NOT NULL DEFAULT 'WHATSAPP';

-- AlterTable Message
ALTER TABLE "Message"
  ADD COLUMN IF NOT EXISTS "channel" "ChannelType" NOT NULL DEFAULT 'WHATSAPP';
