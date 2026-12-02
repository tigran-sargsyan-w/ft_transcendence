-- Additive migration. No existing user or session is changed.
CREATE TABLE "two_factor_credentials" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "encryptedSecret" TEXT NOT NULL,
    "lastUsedStep" INTEGER NOT NULL,
    "enabledAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "two_factor_credentials_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "two_factor_credentials_lastUsedStep_check" CHECK ("lastUsedStep" >= 0)
);

CREATE UNIQUE INDEX "two_factor_credentials_userId_key"
    ON "two_factor_credentials"("userId");

CREATE TABLE "two_factor_recovery_codes" (
    "selector" TEXT NOT NULL,
    "credentialId" UUID NOT NULL,
    "codeHash" TEXT NOT NULL,
    CONSTRAINT "two_factor_recovery_codes_pkey" PRIMARY KEY ("selector"),
    CONSTRAINT "two_factor_recovery_codes_selector_check" CHECK ("selector" ~ '^[0-9a-f]{16}$')
);

CREATE INDEX "two_factor_recovery_codes_credentialId_idx"
    ON "two_factor_recovery_codes"("credentialId");

ALTER TABLE "two_factor_credentials" ADD CONSTRAINT "two_factor_credentials_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "users"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "two_factor_recovery_codes" ADD CONSTRAINT "two_factor_recovery_codes_credentialId_fkey"
    FOREIGN KEY ("credentialId") REFERENCES "two_factor_credentials"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
