import { useState } from "react";
import { Link } from "react-router";
import { Check, UserMinus, UserPlus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useUserManagement } from "../UserManagementContext";
import { getRelationshipStatus } from "../state";

export function RelationshipActions({ userId }: { userId: string }) {
  const management = useUserManagement();
  const status = getRelationshipStatus(management, userId);
  const [error, setError] = useState("");
  const [confirmRemove, setConfirmRemove] = useState(false);
  const incoming = management.requests.incoming.find(({ user }) => user.id === userId);
  const outgoing = management.requests.outgoing.find(({ user }) => user.id === userId);

  async function act(operation: () => Promise<void>) {
    setError("");
    try {
      await operation();
      setConfirmRemove(false);
    } catch (error) {
      setError(error instanceof Error ? error.message : "Cannot update friendship.");
    }
  }
  const disabled = management.relationshipBusy || management.loading || Boolean(management.error);
  let actions;
  if (status === "friends") {
    actions = confirmRemove ? (
      <div className="flex flex-wrap items-center gap-2">
        <Button size="lg" variant="destructive" disabled={disabled} onClick={() => void act(() => management.removeFriend(userId))}>Confirm removal</Button>
        <Button size="lg" variant="outline" onClick={() => setConfirmRemove(false)}>Cancel</Button>
      </div>
    ) : (
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="secondary">Friends</Badge>
        <Button asChild size="lg" variant="outline"><Link to={"/messages?user=" + encodeURIComponent(userId)}>Message</Link></Button>
        <Button size="lg" variant="outline" disabled={disabled} onClick={() => setConfirmRemove(true)}><UserMinus /> Remove friend</Button>
      </div>
    );
  } else if (status === "incoming" && incoming) {
    actions = (
      <div className="flex flex-wrap items-center gap-2">
        <Button size="lg" disabled={disabled} onClick={() => void act(() => management.acceptFriendRequest(incoming.id))}><Check /> Accept</Button>
        <Button size="lg" variant="outline" disabled={disabled} onClick={() => void act(() => management.declineFriendRequest(incoming.id))}><X /> Decline</Button>
      </div>
    );
  } else if (status === "outgoing" && outgoing) {
    actions = (
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="secondary">Pending</Badge>
        <Button size="lg" variant="outline" disabled={disabled} onClick={() => void act(() => management.cancelFriendRequest(outgoing.id))}>Cancel request</Button>
      </div>
    );
  } else {
    actions = <Button size="lg" variant="outline" disabled={disabled} onClick={() => void act(() => management.sendFriendRequest(userId))}><UserPlus /> Add friend</Button>;
  }
  return <div className="flex flex-col gap-1">{actions}{error && <p role="alert" className="text-sm text-destructive">{error}</p>}</div>;
}
