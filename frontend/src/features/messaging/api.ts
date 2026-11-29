import { api } from "@/services/api";
import type { ConversationPage, DirectMessage, HistoryPage, MessageDraft } from "./types";

function pageQuery(before?: string) {
  const query = new URLSearchParams({ limit: "50" });
  if (before) query.set("before", before);
  return query.toString();
}

export function getConversations(before?: string, signal?: AbortSignal) {
  return api<ConversationPage>("/messages/conversations?" + pageQuery(before), { signal });
}

export function getHistory(peerId: string, before?: string, signal?: AbortSignal) {
  return api<HistoryPage>("/messages/" + encodeURIComponent(peerId) + "?" + pageQuery(before), { signal });
}

export function sendMessage(peerId: string, draft: MessageDraft, signal?: AbortSignal) {
  return api<DirectMessage>("/messages/" + encodeURIComponent(peerId), {
    method: "POST", body: JSON.stringify(draft), signal,
  });
}
