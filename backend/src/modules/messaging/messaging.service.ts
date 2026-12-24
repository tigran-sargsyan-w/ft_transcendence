import {
  ConflictException, HttpException, Injectable, InternalServerErrorException,
  Logger, NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { isUUID } from 'class-validator';
import { validationError } from '../../shared/validation/validation-error.js';
import { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../shared/prisma/prisma.service.js';
import { friendPair } from '../users/friends/friend-pair.js';
import type { MessagePageDto, SendMessageDto } from './dto/message.dto.js';
import { MessagingEvents, type DirectMessageView } from './messaging-events.js';

const inaccessible = () => new NotFoundException('Conversation unavailable', {
  errorCode: 'CONVERSATION_NOT_FOUND',
});

const invalidCursor = () => validationError({ before: ['Invalid conversation cursor'] });

function pairFilter(userId: string, peerId: string) {
  return { OR: [
    { senderId: userId, recipientId: peerId },
    { senderId: peerId, recipientId: userId },
  ] };
}

function ownFilter(userId: string) {
  return { OR: [{ senderId: userId }, { recipientId: userId }] };
}

function assertPeer(userId: string, peerId: string) {
  if (userId === peerId) {
    throw validationError({ userId: ['Cannot message yourself'] });
  }
}

function checkRetry(message: DirectMessageView, peerId: string, content: string) {
  if (message.recipientId !== peerId || message.content !== content) {
    throw new ConflictException('Message identifier already used', {
      errorCode: 'MESSAGE_ID_CONFLICT',
    });
  }
  return { message, created: false };
}

type ConversationRow = DirectMessageView & {
  peerId: string;
  displayName: string;
  avatarUrl: string | null;
  canSend: boolean;
};

@Injectable()
export class MessagingService {
  private readonly logger = new Logger(MessagingService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly events: MessagingEvents,
  ) {}

  private async safe<T>(operation: () => Promise<T>): Promise<T> {
    try {
      return await operation();
    } catch (error) {
      if (error instanceof HttpException) throw error;
      // Do not log Prisma errors: they may include bound message content.
      this.logger.error('Direct messaging database operation failed');
      throw new InternalServerErrorException();
    }
  }

  async send(userId: string, rawPeerId: string, dto: SendMessageDto) {
    const peerId = rawPeerId.toLowerCase();
    assertPeer(userId, peerId);
    // Count Unicode code points explicitly, matching VARCHAR(2000). Some
    // validation libraries count variation sequences as a single character.
    if (!dto || typeof dto !== 'object' || Array.isArray(dto) ||
        typeof dto.clientMessageId !== 'string' || !isUUID(dto.clientMessageId)) {
      throw validationError({ clientMessageId: ['Expected a UUID'] });
    }
    if (typeof dto.content !== 'string' || Array.from(dto.content).length > 2000 ||
        !dto.content.trim() || /[\0\uD800-\uDFFF]/u.test(dto.content)) {
      throw validationError({ content: ['Expected 1–2000 non-blank Unicode code points'] });
    }
    const clientMessageId = dto.clientMessageId.toLowerCase();
    const key = { senderId_clientMessageId: { senderId: userId, clientMessageId } };
    const result = await this.safe(() => this.prisma.$transaction(async (tx) => {
      const existing = await tx.directMessage.findUnique({ where: key });
      if (existing) return checkRetry(existing, peerId, dto.content);

      const pair = friendPair(userId, peerId);
      // Keep the accepted friendship locked until the message commits.
      // DELETE/UPDATE of this row must wait, or wins before this lookup.
      const accepted = await tx.$queryRaw<{ id: string }[]>`
        SELECT "id" FROM "friendships"
        WHERE "userLowId" = ${pair.userLowId}::uuid
          AND "userHighId" = ${pair.userHighId}::uuid
          AND "status" = 'accepted'
        FOR SHARE
      `;
      if (accepted.length === 0) {
        // A concurrent identical request may have committed before removal.
        const retry = await tx.directMessage.findUnique({ where: key });
        if (retry) return checkRetry(retry, peerId, dto.content);
        throw inaccessible();
      }

      // INSERT ON CONFLICT DO NOTHING: no UPDATE privilege and no aborted
      // transaction on a concurrent duplicate clientMessageId.
      const inserted = await tx.directMessage.createMany({
        data: [{ id: randomUUID(), senderId: userId, recipientId: peerId,
          clientMessageId, content: dto.content }],
        skipDuplicates: true,
      });
      const message = await tx.directMessage.findUniqueOrThrow({ where: key });
      return inserted.count === 1
        ? { message, created: true }
        : checkRetry(message, peerId, dto.content);
    }, { isolationLevel: 'ReadCommitted' }));

    if (result.created) this.events.created(result.message);
    return result;
  }

  async history(userId: string, rawPeerId: string, page: MessagePageDto) {
    const peerId = rawPeerId.toLowerCase();
    assertPeer(userId, peerId);
    const pair = pairFilter(userId, peerId);
    return this.safe(() => this.prisma.$transaction(async (tx) => {
      const friendship = await tx.friendship.findUnique({
        where: { userLowId_userHighId: friendPair(userId, peerId) },
        select: { status: true },
      });
      const canSend = friendship?.status === 'accepted';
      if (!canSend && !await tx.directMessage.findFirst({ where: pair, select: { id: true } })) {
        throw inaccessible();
      }
      const anchor = page.before ? await tx.directMessage.findFirst({
        where: { ...pair, id: page.before.toLowerCase() },
        select: { createdAt: true, id: true },
      }) : null;
      if (page.before && !anchor) throw invalidCursor();
      const rows = await tx.directMessage.findMany({
        where: anchor ? { AND: [pair, { OR: [
          { createdAt: { lt: anchor.createdAt } },
          { createdAt: anchor.createdAt, id: { lt: anchor.id } },
        ] }] } : pair,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: page.limit + 1,
      });
      const hasMore = rows.length > page.limit;
      const messages = rows.slice(0, page.limit);
      return { canSend, messages, hasMore, nextCursor: hasMore ? messages.at(-1)!.id : null };
    }, { isolationLevel: 'RepeatableRead' }));
  }

  async conversations(userId: string, page: MessagePageDto) {
    return this.safe(() => this.prisma.$transaction(async (tx) => {
      const anchor = page.before ? await tx.directMessage.findFirst({
        where: { ...ownFilter(userId), id: page.before.toLowerCase() },
        select: { createdAt: true, id: true },
      }) : null;
      if (page.before && !anchor) throw invalidCursor();
      const before = anchor
        ? Prisma.sql`WHERE (m."createdAt", m."id") < (${anchor.createdAt}::timestamp, ${anchor.id}::uuid)`
        : Prisma.empty;
      // One latest message per peer, then paginate the resulting summaries.
      // All candidates are restricted to the authenticated user's messages.
      const rows = await tx.$queryRaw<ConversationRow[]>`
        WITH own AS (
          SELECT *, "recipientId" AS "peerId" FROM "direct_messages" WHERE "senderId" = ${userId}::uuid
          UNION ALL
          SELECT *, "senderId" AS "peerId" FROM "direct_messages" WHERE "recipientId" = ${userId}::uuid
        ), latest AS (
          SELECT DISTINCT ON ("peerId") * FROM own
          ORDER BY "peerId", "createdAt" DESC, "id" DESC
        )
        SELECT m.*, u."displayName", u."avatarUrl",
          COALESCE(f."status" = 'accepted', false) AS "canSend"
        FROM latest m
        JOIN "users" u ON u."id" = m."peerId"
        LEFT JOIN "friendships" f
          ON f."userLowId" = LEAST(${userId}::uuid, m."peerId")
          AND f."userHighId" = GREATEST(${userId}::uuid, m."peerId")
        ${before}
        ORDER BY m."createdAt" DESC, m."id" DESC
        LIMIT ${page.limit + 1}
      `;
      const items = rows.slice(0, page.limit).map((row) => ({
        user: { id: row.peerId, displayName: row.displayName, avatarUrl: row.avatarUrl },
        canSend: row.canSend,
        lastMessage: { id: row.id, senderId: row.senderId,
          content: row.content, createdAt: row.createdAt },
      }));
      return { items, nextCursor: rows.length > page.limit ? items.at(-1)!.lastMessage.id : null };
    }, { isolationLevel: 'RepeatableRead' }));
  }
}
