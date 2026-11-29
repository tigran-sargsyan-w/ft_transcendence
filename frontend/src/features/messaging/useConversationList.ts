import { useCallback, useEffect, useRef, useState } from "react";
import { useRealtime } from "@/features/realtime/RealtimeContext";
import { useUserManagement } from "@/features/users/UserManagementContext";
import { getConversations } from "./api";
import { peerFor, readMessageEvent } from "./state";
import type { Conversation } from "./types";

export function useConversationList() {
  const { socket } = useRealtime();
  const { profile, handleError } = useUserManagement();
  const [items, setItems] = useState<Conversation[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const request = useRef<AbortController | null>(null);
  const loadedCount = useRef(0);
  const dirty = useRef(false);
  const refresh = useCallback(async (before?: string) => {
    if (request.current) {
      if (!before) dirty.current = true;
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError("");
    try {
      const result = await getConversations(before, controller.signal);
      let rows = result.items;
      let cursor = result.nextCursor;
      // Keep the number of visible summaries when refreshing after a reconnect.
      const target = Math.max(50, loadedCount.current);
      while (!before && cursor && rows.length < target) {
        const page = await getConversations(cursor, controller.signal);
        rows = [...rows, ...page.items];
        cursor = page.nextCursor;
      }
      if (controller.signal.aborted) return;
      setItems((previous) => {
        const byPeer = new Map((before ? previous : []).map((row) => [row.user.id, row]));
        for (const row of rows) byPeer.set(row.user.id, row);
        const next = [...byPeer.values()].sort((a, b) => {
          const x = a.lastMessage, y = b.lastMessage;
          return x.createdAt === y.createdAt ? (x.id < y.id ? 1 : x.id > y.id ? -1 : 0)
            : x.createdAt < y.createdAt ? 1 : -1;
        });
        loadedCount.current = next.length;
        return next;
      });
      setNextCursor(cursor);
    } catch (error) {
      if (controller.signal.aborted) return;
      handleError(error);
      setError(error instanceof Error ? error.message : "Cannot load conversations.");
    } finally {
      if (request.current === controller) {
        request.current = null;
        setBusy(false);
      }
    }
  }, [handleError]);

  useEffect(() => {
    const invalidate = () => { dirty.current = true; };
    const receive = (value: unknown) => {
      const message = readMessageEvent(value);
      if (message && peerFor(message, profile.id)) invalidate();
    };
    socket.on("message:created", receive);
    socket.on("connect", invalidate);
    window.addEventListener("focus", invalidate);
    // Coalesce bursts rather than issuing one REST request per socket event.
    const timer = window.setInterval(() => {
      if (!dirty.current || request.current) return;
      dirty.current = false;
      void refresh();
    }, 1000);
    void refresh();
    return () => {
      socket.off("message:created", receive);
      socket.off("connect", invalidate);
      window.removeEventListener("focus", invalidate);
      window.clearInterval(timer);
      request.current?.abort();
      request.current = null;
      dirty.current = false;
    };
  }, [socket, profile.id, refresh]);

  return { items, nextCursor, busy, error, refresh };
}
