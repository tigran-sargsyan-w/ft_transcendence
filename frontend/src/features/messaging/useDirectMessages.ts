import { useCallback, useEffect, useRef, useState } from "react";
import { useRealtime } from "@/features/realtime/RealtimeContext";
import { useUserManagement } from "@/features/users/UserManagementContext";
import { ApiError } from "@/services/api";
import { getHistory, sendMessage } from "./api";
import { compareMessages, mergeMessages, peerFor, readMessageEvent } from "./state";
import type { DirectMessage, MessageDraft } from "./types";

// The caller keys the conversation by peerId, so switching peers unmounts
// this hook and aborts all requests belonging to the previous conversation.
export function useDirectMessages(peerId: string) {
  const { socket, status } = useRealtime();
  const { profile, handleError } = useUserManagement();
  const [messages, setMessages] = useState<DirectMessage[]>([]);
  const [canSend, setCanSend] = useState(false);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(true);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const history = useRef<DirectMessage[]>([]);
  const request = useRef<AbortController | null>(null);
  const sendRequest = useRef<AbortController | null>(null);
  const dirty = useRef(false);

  const merge = useCallback((incoming: DirectMessage[]) => {
    const own = incoming.filter((m) => peerFor(m, profile.id) === peerId);
    history.current = mergeMessages(history.current, own);
    setMessages(history.current);
  }, [peerId, profile.id]);

  const refresh = useCallback(async (before?: string) => {
    if (request.current) {
      if (!before) dirty.current = true;
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError("");
    const oldest = before ? undefined : history.current[0];
    try {
      const first = await getHistory(peerId, before, controller.signal);
      let page = first;
      // Fetch back to the previously loaded boundary, not just the latest
      // 50 messages: a long disconnect may have missed several pages.
      let incoming = first.messages;
      while (!before && oldest && page.nextCursor
          && (!page.messages.length || compareMessages(page.messages.at(-1)!, oldest) > 0)) {
        page = await getHistory(peerId, page.nextCursor, controller.signal);
        incoming = [...incoming, ...page.messages];
      }
      if (controller.signal.aborted) return;
      merge(incoming);
      setCanSend(first.canSend);
      setNextCursor(page.nextCursor);
      setReady(true);
    } catch (error) {
      if (controller.signal.aborted) return;
      handleError(error);
      setCanSend(false);
      setError(error instanceof Error ? error.message : "Cannot load messages.");
    } finally {
      if (request.current === controller) {
        request.current = null;
        setBusy(false);
      }
    }
  }, [peerId, merge, handleError]);

  useEffect(() => {
    function receive(value: unknown) {
      const message = readMessageEvent(value);
      if (message && peerFor(message, profile.id) === peerId) merge([message]);
    }
    const invalidate = () => { dirty.current = true; };
    socket.on("message:created", receive);
    socket.on("connect", invalidate);
    window.addEventListener("focus", invalidate);
    const timer = window.setInterval(() => {
      if (!dirty.current || request.current) return;
      dirty.current = false;
      void refresh();
    }, 1000);
    const initial = window.setTimeout(() => {
      if (!request.current) void refresh();
    }, 0);
    return () => {
      window.clearTimeout(initial);
      socket.off("message:created", receive);
      socket.off("connect", invalidate);
      window.removeEventListener("focus", invalidate);
      window.clearInterval(timer);
      request.current?.abort();
      request.current = null;
      sendRequest.current?.abort();
      sendRequest.current = null;
      dirty.current = false;
    };
  }, [socket, profile.id, peerId, merge, refresh]);

  async function send(draft: MessageDraft) {
    if (sendRequest.current) return false;
    const controller = new AbortController();
    sendRequest.current = controller;
    setSending(true);
    try {
      const message = await sendMessage(peerId, draft, controller.signal);
      if (controller.signal.aborted) return false;
      merge([message]);
      return true;
    } catch (error) {
      if (controller.signal.aborted) return false;
      handleError(error);
      if (error instanceof ApiError && (error.status === 403 || error.status === 404)) {
        setCanSend(false);
        void refresh();
      }
      throw error;
    } finally {
      if (sendRequest.current === controller) {
        sendRequest.current = null;
        setSending(false);
      }
    }
  }

  return { messages, canSend, ready, busy, nextCursor, error, sending, status, refresh, send };
}
