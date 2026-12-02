import { Link, useSearchParams } from "react-router";
import { Button } from "@/components/ui/button";
import { MainCard } from "@/components/cards/MainCard";
import { UserAvatar } from "@/features/users/components/UserAvatar";
import { useUserManagement } from "@/features/users/UserManagementContext";
import { ConversationPanel } from "@/features/messaging/ConversationPanel";
import { useConversationList } from "@/features/messaging/useConversationList";

export default function Messages() {
  const [params, setParams] = useSearchParams();
  const peerId = params.get("user")?.toLowerCase() ?? "";
  const { profile, friends, presenceReady, loading, error } = useUserManagement();
  const conversations = useConversationList();
  const rows = new Map(conversations.items.map((item) => [item.user.id, {
    user: item.user,
    preview: item.lastMessage.content,
    readOnly: loading || Boolean(error) ? !item.canSend : !friends.some(({ user }) => user.id === item.user.id),
  }]));
  for (const friend of friends) {
    if (!rows.has(friend.user.id)) rows.set(friend.user.id, { user: friend.user, preview: "Start a conversation", readOnly: false });
  }
  const validPeer = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(peerId) && peerId !== profile.id;

  return (
    <section className="mx-auto flex w-full max-w-6xl flex-col gap-4 p-4 md:p-6">
      <header>
        <h1 className="font-heading text-3xl font-semibold">Messages</h1>
        <p className="text-sm text-muted-foreground">Private conversations with your connections.</p>
      </header>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <div className="grid min-w-0 gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
        <MainCard title="Conversations" className="min-w-0">
          <div className="flex flex-col gap-2">
            <Button asChild variant="outline"><Link to="/friends">Find friends</Link></Button>
            {conversations.error && <p role="alert" className="text-sm text-destructive">{conversations.error}</p>}
            <Button variant="ghost" disabled={conversations.busy} onClick={() => void conversations.refresh()}>Refresh conversations</Button>
            {(loading || conversations.busy) && <p role="status" className="text-sm text-muted-foreground">Loading conversations…</p>}
            {!loading && !conversations.busy && rows.size === 0 && <p className="text-sm text-muted-foreground">No conversations yet.</p>}
            <ul className="max-h-[50vh] divide-y overflow-y-auto">
              {[...rows.values()].map(({ user, preview, readOnly }) => {
                const friend = friends.find((f) => f.user.id === user.id);
                return <li key={user.id}>
                  <button type="button" aria-current={peerId === user.id ? "true" : undefined}
                    className={"flex w-full items-center gap-2 rounded-md p-2 text-left hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring " + (peerId === user.id ? "bg-muted" : "")}
                    onClick={() => setParams({ user: user.id })}>
                    <UserAvatar user={user} isOnline={presenceReady ? friend?.isOnline : undefined} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{user.displayName}</span>
                      <span className="block truncate text-xs text-muted-foreground">{readOnly ? "Read-only · " : ""}{preview}</span>
                    </span>
                  </button>
                </li>;
              })}
            </ul>
            {conversations.nextCursor && <Button variant="outline" disabled={conversations.busy} onClick={() => void conversations.refresh(conversations.nextCursor ?? undefined)}>Load older conversations</Button>}
          </div>
        </MainCard>
        {validPeer ? <ConversationPanel key={peerId} peerId={peerId} onSent={() => void conversations.refresh()} /> : <MainCard title="Select a conversation"><p className="text-sm text-muted-foreground">{peerId ? "Invalid conversation." : "Choose a friend or an existing conversation to get started."}</p></MainCard>}
      </div>
    </section>
  );
}
