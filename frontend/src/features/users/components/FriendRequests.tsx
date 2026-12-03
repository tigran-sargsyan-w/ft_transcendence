import { MainCard } from "@/components/cards/MainCard";
import { useUserManagement } from "../UserManagementContext";
import type { FriendRequest } from "../types";
import { UserListItem } from "./UserListItem";

function RequestList({ title, requests, empty }: { title: string; requests: FriendRequest[]; empty: string }) {
  return (
    <MainCard title={`${title} (${requests.length})`}>
      {requests.length === 0 ? (
        <p className="py-4 text-sm text-muted-foreground">{empty}</p>
      ) : (
        <ul className="divide-y">
          {requests.map((request) => (
            <UserListItem key={request.id} user={request.user}
              description={`Requested ${new Date(request.createdAt).toLocaleDateString()}`} />
          ))}
        </ul>
      )}
    </MainCard>
  );
}

export function FriendRequests() {
  const { requests } = useUserManagement();
  return (
    <div className="flex flex-col gap-4">
      <RequestList title="Incoming requests" requests={requests.incoming} empty="No incoming requests." />
      <RequestList title="Outgoing requests" requests={requests.outgoing} empty="No outgoing requests." />
    </div>
  );
}
