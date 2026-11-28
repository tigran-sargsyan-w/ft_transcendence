import type { Friendship } from "./types";

export interface PresenceChange {
  userId: string;
  isOnline: boolean;
}

export function readPresenceChange(message: unknown): PresenceChange | null {
  if (!message || typeof message !== "object" || !("payload" in message)) return null;
  const payload = message.payload;
  if (!("event" in message) || message.event !== "presence:changed" || !payload || typeof payload !== "object") return null;
  if (!("userId" in payload) || typeof payload.userId !== "string" || !("isOnline" in payload) || typeof payload.isOnline !== "boolean") return null;
  return { userId: payload.userId, isOnline: payload.isOnline };
}

// Events never create a friendship. Overlay only onto accepted server rows.
export function applyPresenceChanges(friends: Friendship[], changes: ReadonlyMap<string, boolean>): Friendship[] {
  return friends.map((friend) => {
    const online = changes.get(friend.user.id);
    return online === undefined || online === friend.isOnline ? friend : { ...friend, isOnline: online };
  });
}
