import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import { MainCard } from "@/components/cards/MainCard";
import { useUserManagement } from "@/features/users/UserManagementContext";
import { UserAvatar } from "@/features/users/components/UserAvatar";
import { getUserProfile } from "@/features/users/api";
import { useUserQuery } from "@/features/users/useUserQuery";
import { MAX_MESSAGE_LENGTH, messageLength, validMessage } from "./state";
import { useDirectMessages } from "./useDirectMessages";
import type { MessageDraft } from "./types";

export function ConversationPanel({ peerId, onSent }: { peerId: string; onSent: () => void }) {
  const { profile, friends, presenceReady, loading, error: friendshipError } = useUserManagement();
  const { data: peer } = useUserQuery(peerId, getUserProfile);
  const chat = useDirectMessages(peerId);
  const [content, setContent] = useState("");
  const [pending, setPending] = useState<MessageDraft | null>(null);
  const [sendError, setSendError] = useState("");
  const scroll = useRef<HTMLDivElement>(null);
  const previousNewest = useRef<string | undefined>(undefined);
  const nearBottom = useRef(true);
  const submitLock = useRef(false);
  const friend = friends.find(({ user }) => user.id === peerId);
  const allowed = chat.ready && chat.canSend && Boolean(friend) && !loading && !friendshipError;

  // A friendship change detected by the shared provider must refresh canSend.
  const isFriend = Boolean(friend);
  const refresh = chat.refresh;
  useEffect(() => { void refresh(); }, [isFriend, refresh]);

  // Scroll on new messages, not when loading older pages.
  const newest = chat.messages.at(-1)?.id;
  useEffect(() => {
    if (newest && previousNewest.current !== newest && scroll.current) {
      const el = scroll.current;
      if (!previousNewest.current || nearBottom.current)
        el.scrollTop = el.scrollHeight;
    }
    previousNewest.current = newest;
  }, [newest]);

  async function submit() {
    if (!allowed || chat.sending || submitLock.current || !validMessage(content)) return;
    submitLock.current = true;
    const draft = pending ?? { clientMessageId: crypto.randomUUID(), content };
    nearBottom.current = true;
    setPending(draft);
    setSendError("");
    try {
      if (await chat.send(draft)) {
        setPending(null);
        setContent("");
        onSent();
      }
    } catch (error) {
      setSendError(error instanceof Error ? error.message : "Cannot send message.");
    } finally {
      submitLock.current = false;
    }
  }

  const name = peer?.displayName ?? friend?.user.displayName ?? "Conversation";
  const user = peer ?? friend?.user;
  return (
    <MainCard title={name} className="min-w-0">
      <div className="flex flex-col gap-3">
        <header className="flex flex-wrap items-center justify-between gap-2">
          {user && <Link className="flex min-w-0 items-center gap-2" to={"/users/" + encodeURIComponent(peerId)}>
            <UserAvatar user={user} isOnline={presenceReady ? friend?.isOnline : undefined} />
            <span className="break-all text-sm underline">View profile</span>
          </Link>}
          <Button variant="outline" disabled={chat.busy} onClick={() => void chat.refresh()}>Refresh</Button>
        </header>
        {chat.status !== "connected" && <p role="status" className="text-sm text-muted-foreground">Live connection unavailable. History will synchronize on reconnect.</p>}
        {chat.error && <p role="alert" className="text-sm text-destructive">{chat.error}</p>}
        <div ref={scroll} onScroll={(event) => {
          const el = event.currentTarget;
          nearBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 160;
        }} className="flex h-[min(50vh,32rem)] flex-col gap-3 overflow-y-auto rounded-md border p-3" aria-label="Message history">
          {chat.nextCursor && <Button variant="outline" disabled={chat.busy} onClick={() => void chat.refresh(chat.nextCursor ?? undefined)}>Load older messages</Button>}
          {chat.busy && <p role="status" className="text-sm text-muted-foreground">Loading messages…</p>}
          {chat.ready && chat.messages.length === 0 && !chat.busy && <p className="text-sm text-muted-foreground">No messages yet.</p>}
          {chat.messages.map((message) => {
            const mine = message.senderId === profile.id;
            return <article key={message.id} className={mine ? "ml-auto max-w-[85%] rounded-lg bg-primary px-3 py-2 text-primary-foreground" : "mr-auto max-w-[85%] rounded-lg bg-muted px-3 py-2"}>
              <p className="text-xs font-medium">{mine ? "You" : name}</p>
              <p className="whitespace-pre-wrap [overflow-wrap:anywhere] text-sm">{message.content}</p>
              <time className="text-xs opacity-80" dateTime={message.createdAt}>{new Date(message.createdAt).toLocaleString()}</time>
            </article>;
          })}
        </div>
        {chat.ready && !allowed && <p role="status" className="text-sm text-muted-foreground">Read-only. You must be accepted friends to send messages.</p>}
        <form className="flex flex-col gap-2" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
          <label htmlFor="message-content" className="text-sm font-medium">Message</label>
          <textarea id="message-content" className="min-h-20 w-full resize-y rounded-md border bg-background p-3 text-sm"
            value={content} disabled={!allowed || chat.sending || Boolean(pending)}
            onChange={(event) => setContent(event.target.value)} placeholder="Write a message…" />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className={messageLength(content) > MAX_MESSAGE_LENGTH ? "text-sm text-destructive" : "text-sm text-muted-foreground"}>{messageLength(content)} / {MAX_MESSAGE_LENGTH}</span>
            <div className="flex gap-2">
              {pending && !chat.sending && <Button type="button" variant="outline" onClick={() => { setPending(null); setSendError(""); setContent(""); }}>Discard draft</Button>}
              <Button type="submit" disabled={!allowed || chat.sending || !validMessage(content)}>{chat.sending ? "Sending…" : pending ? "Retry send" : "Send"}</Button>
            </div>
          </div>
          {sendError && <p role="alert" className="text-sm text-destructive">{sendError}{pending ? " Retry uses the same message ID. Refresh history before discarding an uncertain send." : ""}</p>}
        </form>
      </div>
    </MainCard>
  );
}
