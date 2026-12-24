import type { PrismaService } from '../../src/shared/prisma/prisma.service.js';

// The Prisma client is generated during the build, after unit tests in CI.
vi.mock('../../src/shared/prisma/prisma.service.js', () => ({
  PrismaService: class PrismaService {},
}));

import type { AdvancedSearchUsersDto } from '../../src/modules/users/dto/advanced-search-users.dto.js';
import { UsersService } from '../../src/modules/users/users.service.js';

const ADA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const BOB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

function subject() {
  const prisma = {
    user: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      update: vi.fn(),
    },
  };

  return {
    prisma,
    users: new UsersService(prisma as unknown as PrismaService),
  };
}

describe('UsersService profiles and search', () => {
  it('uses a bounded, case-insensitive query and selects public fields only', async () => {
    const { users, prisma } = subject();
    const bob = { id: BOB, displayName: 'Bob', avatarUrl: null };
    prisma.user.findMany.mockResolvedValue([bob]);

    const results = await users.searchUsers(ADA, 'Bo', 10);

    expect(results).toEqual([bob]);
    expect(prisma.user.findMany).toHaveBeenCalledWith({
      where: {
        id: { not: ADA },
        displayName: { contains: 'Bo', mode: 'insensitive' },
      },
      select: { id: true, displayName: true, avatarUrl: true },
      orderBy: [{ displayName: 'asc' }, { id: 'asc' }],
      take: 10,
    });
    expect(prisma.user.findUnique).not.toHaveBeenCalled();
  });

  it('escapes LIKE wildcards and backslashes instead of widening results', async () => {
    const { users, prisma } = subject();
    prisma.user.findMany.mockResolvedValue([]);

    await users.searchUsers(ADA, '100%_\\', 20);

    expect(prisma.user.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: { not: ADA },
          displayName: {
            contains: '100\\%\\_\\\\',
            mode: 'insensitive',
          },
        },
      }),
    );
  });

  it('selects the account fields when the owner updates their profile', async () => {
    const { users, prisma } = subject();

    await users.updateProfile(ADA, { displayName: 'Ada' });

    expect(prisma.user.update).toHaveBeenCalledWith({
      where: { id: ADA },
      data: { displayName: 'Ada' },
      select: {
        id: true,
        email: true,
        displayName: true,
        avatarUrl: true,
        createdAt: true,
        updatedAt: true,
      },
    });
  });

  it('preserves the existing public profile lookup', async () => {
    const { users, prisma } = subject();
    const bob = { id: BOB, displayName: 'Bob', avatarUrl: null };
    prisma.user.findUnique.mockResolvedValue(bob);

    expect(await users.findProfile(BOB)).toEqual(bob);
    expect(prisma.user.findUnique).toHaveBeenCalledWith({
      where: { id: BOB },
      select: { id: true, displayName: true, avatarUrl: true },
    });
  });
});

describe('UsersService advanced search', () => {
  const criteria: AdvancedSearchUsersDto = {
    search: '', relationship: 'all', sort: 'name_asc', page: 1, limit: 10,
  };

  function advancedSubject() {
    const tx = {
      user: {
        count: vi.fn().mockResolvedValue(23),
        findMany: vi.fn().mockResolvedValue([]),
      },
    };
    const prisma = {
      $transaction: vi.fn((operation: (client: typeof tx) => unknown) => operation(tx)),
    };
    return { tx, prisma, users: new UsersService(prisma as unknown as PrismaService) };
  }

  it('counts and selects public fields using the same snapshot and predicate', async () => {
    const { users, tx, prisma } = advancedSubject();
    const bob = { id: BOB, displayName: 'Bob', avatarUrl: null };
    tx.user.findMany.mockResolvedValue([bob]);
    const result = await users.advancedSearchUsers(ADA, {
      ...criteria, search: '100%_\\', page: 3, limit: 5,
    });
    const where = {
      id: { not: ADA },
      displayName: { contains: '100\\%\\_\\\\', mode: 'insensitive' },
    };
    expect(prisma.$transaction).toHaveBeenCalledWith(
      expect.any(Function), { isolationLevel: 'RepeatableRead' },
    );
    expect(tx.user.count).toHaveBeenCalledWith({ where });
    expect(tx.user.findMany).toHaveBeenCalledWith({
      where,
      select: { id: true, displayName: true, avatarUrl: true },
      orderBy: [{ displayName: 'asc' }, { id: 'asc' }],
      skip: 10, take: 5,
    });
    expect(result).toEqual({
      items: [bob], pagination: { page: 3, limit: 5, total: 23, totalPages: 5 },
    });
  });

  it.each([
    ['friends', { status: 'accepted' }],
    ['incoming', { status: 'pending', requestedById: { not: ADA } }],
    ['outgoing', { status: 'pending', requestedById: ADA }],
  ] as const)('anchors %s to the viewer in both canonical pair directions', async (relationship, match) => {
    const { users, tx } = advancedSubject();
    await users.advancedSearchUsers(ADA, { ...criteria, relationship });
    expect(tx.user.count).toHaveBeenCalledWith({
      where: {
        id: { not: ADA },
        OR: [
          { friendshipsAsLow: { some: { ...match, userHighId: ADA } } },
          { friendshipsAsHigh: { some: { ...match, userLowId: ADA } } },
        ],
      },
    });
  });

  it('excludes any relationship with the viewer, not other users relationships', async () => {
    const { users, tx } = advancedSubject();
    await users.advancedSearchUsers(ADA, { ...criteria, relationship: 'none' });
    expect(tx.user.count).toHaveBeenCalledWith({
      where: {
        id: { not: ADA },
        friendshipsAsLow: { none: { userHighId: ADA } },
        friendshipsAsHigh: { none: { userLowId: ADA } },
      },
    });
  });

  it.each([
    ['name_asc', { displayName: 'asc' }],
    ['name_desc', { displayName: 'desc' }],
    ['newest', { createdAt: 'desc' }],
    ['oldest', { createdAt: 'asc' }],
  ] as const)('uses deterministic %s sorting with a UUID tiebreaker', async (sort, order) => {
    const { users, tx } = advancedSubject();
    await users.advancedSearchUsers(ADA, { ...criteria, sort });
    expect(tx.user.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: { not: ADA } },
      orderBy: [order, { id: 'asc' }],
    }));
  });

  it('returns an empty page without silently changing the requested page', async () => {
    const { users, tx } = advancedSubject();
    tx.user.count.mockResolvedValue(0);
    const result = await users.advancedSearchUsers(ADA, { ...criteria, page: 1000, limit: 20 });
    expect(tx.user.findMany).toHaveBeenCalledWith(expect.objectContaining({ skip: 19980, take: 20 }));
    expect(result).toEqual({ items: [], pagination: { page: 1000, limit: 20, total: 0, totalPages: 0 } });
  });
});
