import { Link } from "react-router";
import type { UserRef } from "@/types/user";
import { UserAvatar } from "./UserAvatar";
import { PresenceIndicator } from "./PresenceIndicator";
import { RelationshipActions } from "./RelationshipActions";

interface UserListItemProps {
  user: UserRef;
  isOnline?: boolean;
  description?: string;
}

export function UserListItem({ user, isOnline, description }: UserListItemProps) {
  return (
    <li className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between">
      <Link to={`/users/${encodeURIComponent(user.id)}`} className="flex min-w-0 flex-1 items-center gap-3 rounded-md focus-visible:outline-2 focus-visible:outline-ring">
        <UserAvatar user={user} isOnline={isOnline} />
        <div className="min-w-0">
          <p className="break-words text-sm font-medium hover:underline">{user.displayName}</p>
          {isOnline !== undefined && <PresenceIndicator isOnline={isOnline} />}
          {description && <p className="text-xs text-muted-foreground">{description}</p>}
        </div>
      </Link>
      <RelationshipActions userId={user.id} />
    </li>
  );
}
