import { Link } from "react-router";
import { MainCard } from "@/components/cards/MainCard";
import { Button } from "@/components/ui/button";
import { useUserManagement } from "../UserManagementContext";
import { UserListItem } from "./UserListItem";

export function FriendList() {
  const { friends, presenceReady } = useUserManagement();
  return (
    <MainCard title="Your friends">
      {friends.length === 0 ? (
        <div className="flex flex-col items-start gap-3 py-4">
          <p className="text-sm text-muted-foreground">You don't have any friends yet.</p>
          <Button asChild variant="outline" size="lg"><Link to="/friends?tab=search">Find people</Link></Button>
        </div>
      ) : (
        <ul className="divide-y">
          {friends.map(({ user, isOnline }) => <UserListItem key={user.id} user={user} isOnline={presenceReady ? isOnline : undefined} />)}
        </ul>
      )}
    </MainCard>
  );
}
