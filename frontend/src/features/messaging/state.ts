import type { DirectMessage } from "./types";

export const MAX_MESSAGE_LENGTH = 2000;

export function messageLength(content: string) {
  return Array.from(content).length;
}

export function validMessage(content: string) {
  return content.trim().length > 0 && messageLength(content) <= MAX_MESSAGE_LENGTH
    && !/[\0\uD800-\uDFFF]/u.test(content);
}

export function compareMessages(a: DirectMessage, b: DirectMessage) {
  return a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1
    : a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

export function mergeMessages(...groups: DirectMessage[][]) {
  const byId = new Map<string, DirectMessage>();
  for (const group of groups) for (const message of group) byId.set(message.id, message);
  return [...byId.values()].sort(compareMessages);
}

export function peerFor(message: DirectMessage, userId: string) {
  if (message.senderId === userId && message.recipientId !== userId) return message.recipientId;
  if (message.recipientId === userId && message.senderId !== userId) return message.senderId;
  return null;
}

export function readMessageEvent(value: unknown): DirectMessage | null {
  if (!value || typeof value !== "object" || !("event" in value)
      || value.event !== "message:created" || !("payload" in value)) return null;
  const payload = value.payload;
  if (!payload || typeof payload !== "object") return null;
  const m = payload as Record<string, unknown>;
  if (typeof m.id !== "string" || typeof m.senderId !== "string"
      || typeof m.recipientId !== "string" || typeof m.clientMessageId !== "string"
      || typeof m.content !== "string" || typeof m.createdAt !== "string"
      || !Number.isFinite(Date.parse(m.createdAt))) return null;
  return {
    id: m.id, senderId: m.senderId, recipientId: m.recipientId,
    clientMessageId: m.clientMessageId, content: m.content, createdAt: m.createdAt,
  };
}
