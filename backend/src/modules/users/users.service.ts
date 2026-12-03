import { Injectable, NotFoundException } from '@nestjs/common';
import { PUBLIC_USER } from '../auth/auth.service.js';
import { PrismaService } from '../../shared/prisma/prisma.service.js';
import type { Prisma } from '../../generated/prisma/client.js';
import type {
  AdvancedSearchUsersDto,
  SearchRelationship,
  SearchSort,
} from './dto/advanced-search-users.dto.js';
import { UpdateProfileDto } from './dto/update-profile.dto.js';

// What any logged-in user may read about another one: never the email.
export const PUBLIC_PROFILE = {
  id: true,
  displayName: true,
  avatarUrl: true,
} as const;

// Prisma's PostgreSQL "contains" uses LIKE/ILIKE pattern matching.
// Escape user input so '%' and '_' are searched literally, not as wildcards.
function escapeLikePattern(value: string) {
  return value.replace(/[\\%_]/g, (character) => '\\' + character);
}

// Each relation is anchored to the requesting user, never to a user ID
// supplied by the client. The canonical pair can have either UUID ordering.
function relationshipWhere(
  userId: string,
  relationship: SearchRelationship,
): Prisma.UserWhereInput {
  if (relationship === 'all') return {};
  if (relationship === 'none') {
    return {
      friendshipsAsLow: { none: { userHighId: userId } },
      friendshipsAsHigh: { none: { userLowId: userId } },
    };
  }

  const match: Prisma.FriendshipWhereInput =
    relationship === 'friends'
      ? { status: 'accepted' }
      : {
          status: 'pending',
          requestedById: relationship === 'outgoing'
            ? userId
            : { not: userId },
        };

  return {
    OR: [
      { friendshipsAsLow: { some: { ...match, userHighId: userId } } },
      { friendshipsAsHigh: { some: { ...match, userLowId: userId } } },
    ],
  };
}

const SEARCH_ORDER: Record<SearchSort, Prisma.UserOrderByWithRelationInput[]> = {
  name_asc: [{ displayName: 'asc' }, { id: 'asc' }],
  name_desc: [{ displayName: 'desc' }, { id: 'asc' }],
  newest: [{ createdAt: 'desc' }, { id: 'asc' }],
  oldest: [{ createdAt: 'asc' }, { id: 'asc' }],
};

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  searchUsers(userId: string, search: string, limit: number) {
    return this.prisma.user.findMany({
      where: {
        id: { not: userId },
        displayName: {
          contains: escapeLikePattern(search),
          mode: 'insensitive',
        },
      },
      select: PUBLIC_PROFILE,
      orderBy: [{ displayName: 'asc' }, { id: 'asc' }],
      take: limit,
    });
  }

  advancedSearchUsers(userId: string, query: AdvancedSearchUsersDto) {
    const { search, relationship, sort, page, limit } = query;
    const where: Prisma.UserWhereInput = {
      id: { not: userId },
      ...(search
        ? {
            displayName: {
              contains: escapeLikePattern(search),
              mode: 'insensitive' as const,
            },
          }
        : {}),
      ...relationshipWhere(userId, relationship),
    };

    // Count and items must describe the same database snapshot. No writes.
    return this.prisma.$transaction(async (tx) => {
      const total = await tx.user.count({ where });
      const items = await tx.user.findMany({
        where,
        select: PUBLIC_PROFILE,
        orderBy: SEARCH_ORDER[sort],
        skip: (page - 1) * limit,
        take: limit,
      });
      return {
        items,
        pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
      };
    }, { isolationLevel: 'RepeatableRead' });
  }

  async findProfile(id: string) {
    const profile = await this.prisma.user.findUnique({
      where: { id },
      select: PUBLIC_PROFILE,
    });

    if (!profile) {
      throw new NotFoundException('User not found', {
        errorCode: 'USER_NOT_FOUND',
      });
    }

    return profile;
  }

  updateProfile(id: string, dto: UpdateProfileDto) {
    return this.prisma.user.update({
      where: { id },
      data: { displayName: dto.displayName },
      select: PUBLIC_USER,
    });
  }
}
