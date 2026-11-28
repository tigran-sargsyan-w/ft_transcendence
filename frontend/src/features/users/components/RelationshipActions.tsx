import { useState } from "react";
import { Check, UserMinus, UserPlus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useUserManagement } from "../UserManagementContext";
import { getRelationshipStatus } from "../state";

export function RelationshipActions({ userId }: { userId: string }) {
  const management = useUserManagement();
  const status = getRelationshipStatus(management, userId);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const incoming = management.requests.incoming.find(({ user }) => user.id === userId);
  const outgoing = management.requests.outgoing.find(({ user }) => user.id === userId);

  if (status === "friends") {
    return confirmRemove ? (
      <div className="flex flex-wrap items-center gap-2">
        <Button size="lg" variant="destructive" onClick={() => {
          management.removeFriend(userId);
          setConfirmRemove(false);
        }}>Confirm removal</Button>
        <Button size="lg" variant="outline" onClick={() => setConfirmRemove(false)}>Cancel</Button>
      </div>
    ) : (
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="secondary">Friends</Badge>
        <Button size="lg" variant="outline" onClick={() => setConfirmRemove(true)}><UserMinus /> Remove friend</Button>
      </div>
    );
  }
  if (status === "incoming" && incoming) {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <Button size="lg" onClick={() => management.acceptFriendRequest(incoming.id)}><Check /> Accept</Button>
        <Button size="lg" variant="outline" onClick={() => management.declineFriendRequest(incoming.id)}><X /> Decline</Button>
      </div>
    );
  }
  if (status === "outgoing" && outgoing) {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="secondary">Pending</Badge>
        <Button size="lg" variant="outline" onClick={() => management.cancelFriendRequest(outgoing.id)}>Cancel request</Button>
      </div>
    );
  }
  return (
    <Button size="lg" variant="outline" onClick={() => management.sendFriendRequest(userId)}><UserPlus /> Add friend</Button>
  );
}
