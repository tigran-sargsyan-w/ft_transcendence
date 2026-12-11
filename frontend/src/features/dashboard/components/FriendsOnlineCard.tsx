import { MainCard } from "@/components/cards/MainCard";
import { UserAvatar } from "@/features/users/components/UserAvatar";
import { Link } from "react-router";
import type { dashboardPresenceView } from "@/features/dashboard/presence-state";

export const FriendsOnlineCard = ({ view }: { view: ReturnType<typeof dashboardPresenceView> }) => (
  <MainCard title="Friends Online" linkLabel="View friends" linkTarget="/friends">
    <div className="flex flex-col gap-2">
      <p className="text-sm font-medium">{view.onlineCount === null ? "—" : view.onlineCount}/{view.total ?? "—"} friends online</p>
      {view.notice && <p role="status" className="text-sm text-muted-foreground break-words">{view.notice}</p>}
      {view.online.length > 0 && <ul className="flex flex-wrap gap-2">
        {view.online.map(({ user }) => (
          <li key={user.id} className="min-w-0 max-w-full">
            <Link to={`/users/${encodeURIComponent(user.id)}`} className="flex min-w-0 items-center gap-2 rounded-md border px-2 py-1 hover:underline focus-visible:outline-2 focus-visible:outline-ring">
              <UserAvatar user={user} isOnline />
              <span className="min-w-0 break-words text-sm">{user.displayName}</span>
            </Link>
          </li>
        ))}
      </ul>}
    </div>
  </MainCard>
);
