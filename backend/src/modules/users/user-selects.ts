import type { Prisma } from '../../generated/prisma/client.js';

// Only the account owner receives the email and account timestamps.
export const PUBLIC_USER = {
  id: true,
  email: true,
  displayName: true,
  avatarUrl: true,
  createdAt: true,
  updatedAt: true,
} as const;

export type PublicUser = Prisma.UserGetPayload<{ select: typeof PUBLIC_USER }>;

// Profiles, friends and incident participants share this smaller projection.
export const PUBLIC_PROFILE = {
  id: true,
  displayName: true,
  avatarUrl: true,
} as const;
