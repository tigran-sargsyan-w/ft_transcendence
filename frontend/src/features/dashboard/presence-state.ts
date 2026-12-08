import type { Friendship } from "../users/types.ts";

export function dashboardPresenceView({ friends, loading, error, presenceReady }: {
  friends: Friendship[]; loading: boolean; error: string | null; presenceReady: boolean;
}) {
  const ready = !loading && !error && presenceReady;
  const online = ready ? friends.filter((friend) => friend.isOnline === true) : [];
  const total = loading || error ? null : friends.length;
  const notice = loading ? "Loading friends…"
    : error ? `Friends unavailable (${error}).`
    : !presenceReady ? "Live presence unavailable. Waiting for synchronization."
    : friends.length === 0 ? "You don't have any friends yet."
    : online.length === 0 ? "No friends online." : null;
  return { online, total, onlineCount: ready ? online.length : null, notice };
}
