import type { Prisma } from '../../../generated/prisma/client.js';
import { decryptTotpSecret } from './two-factor-crypto.js';
import { parseRecoveryCode, verifyRecoverySecret } from './two-factor-recovery.js';
import { matchedTotpStep } from './two-factor-totp.js';

type Credential = { id: string; userId: string; encryptedSecret: string };

// Login completion, challenge verification and credential changes must acquire
// this same user row lock in their transaction. This serializes session issuance
// with enrollment/revocation even while no 2FA credential row exists. The UUID
// is a parameter, never interpolated into SQL. Use ReadCommitted transactions.
export async function lockTwoFactorUser(tx: Prisma.TransactionClient, userId: string): Promise<boolean> {
  const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM public.users WHERE id = ${userId}::uuid FOR UPDATE`;
  return rows.length === 1;
}

// Call inside the same transaction that will issue a session or authorize a
// credential change. Conditional UPDATE makes a matched time step single-use;
// the credential generation prevents a challenge from using a replacement key.
export async function consumeTotp(
  tx: Prisma.TransactionClient, credential: Credential, token: unknown, key: Buffer,
  epoch = Math.floor(Date.now() / 1000),
): Promise<boolean> {
  const secret = decryptTotpSecret(credential.encryptedSecret, credential.userId, key);
  const step = await matchedTotpStep(secret, token, epoch);
  if (step === null) return false;
  const updated = await tx.twoFactorCredential.updateMany({
    where: { id: credential.id, userId: credential.userId, lastUsedStep: { lt: step } },
    data: { lastUsedStep: step },
  });
  return updated.count === 1;
}

// One indexed lookup, one Argon2 verification, conditional DELETE. A failed
// verifier check consumes no recovery code. A surrounding transaction must
// also roll back consumption if the requested authentication operation fails.
export async function consumeRecoveryCode(
  tx: Prisma.TransactionClient, credentialId: string, token: unknown,
): Promise<boolean> {
  const parsed = parseRecoveryCode(token);
  if (!parsed) return false;
  const row = await tx.twoFactorRecoveryCode.findFirst({
    where: { selector: parsed.selector, credentialId },
    select: { codeHash: true },
  });
  if (!row || !await verifyRecoverySecret(row.codeHash, parsed.secret)) return false;
  const removed = await tx.twoFactorRecoveryCode.deleteMany({
    where: { selector: parsed.selector, credentialId, codeHash: row.codeHash },
  });
  return removed.count === 1;
}
