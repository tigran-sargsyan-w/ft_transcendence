import type { UserRef } from "@/types/user";

export interface DirectMessage {
  id: string;
  senderId: string;
  recipientId: string;
  clientMessageId: string;
  content: string;
  createdAt: string;
}

export interface Conversation {
  user: UserRef;
  canSend: boolean;
  lastMessage: Pick<DirectMessage, "id" | "senderId" | "content" | "createdAt">;
}

export interface ConversationPage {
  items: Conversation[];
  nextCursor: string | null;
}

export interface HistoryPage {
  canSend: boolean;
  messages: DirectMessage[];
  nextCursor: string | null;
  hasMore: boolean;
}

export interface MessageDraft {
  clientMessageId: string;
  content: string;
}
