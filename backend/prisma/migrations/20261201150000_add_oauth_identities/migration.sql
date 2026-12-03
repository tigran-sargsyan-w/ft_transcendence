-- OAuth-only accounts have no local password. Existing hashes are preserved.
ALTER TABLE "users" ALTER COLUMN "passwordHash" DROP NOT NULL;

CREATE TABLE "oauth_identities" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "provider" TEXT NOT NULL,
    "providerUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "oauth_identities_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "oauth_identities_provider_providerUserId_key"
    ON "oauth_identities"("provider", "providerUserId");
CREATE UNIQUE INDEX "oauth_identities_userId_provider_key"
    ON "oauth_identities"("userId", "provider");

ALTER TABLE "oauth_identities" ADD CONSTRAINT "oauth_identities_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "users"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
