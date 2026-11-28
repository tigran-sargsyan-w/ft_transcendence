import { Link, Navigate, useParams } from "react-router";
import { ArrowLeft } from "lucide-react";
import { MainCard } from "@/components/cards/MainCard";
import { Button } from "@/components/ui/button";
import { UserAvatar } from "@/features/users/components/UserAvatar";
import { PresenceIndicator } from "@/features/users/components/PresenceIndicator";
import { RelationshipActions } from "@/features/users/components/RelationshipActions";
import { getUserProfile } from "@/features/users/api";
import { useUserQuery } from "@/features/users/useUserQuery";
import { ApiError } from "@/services/api";
import { useUserManagement } from "@/features/users/UserManagementContext";

export default function PublicProfile() {
  const { userId } = useParams();
  const { profile, friends, error: connectionsError, refresh, presenceReady } = useUserManagement();
  const { data: user, loading, error, retry } = useUserQuery(userId && userId !== profile.id ? userId : "", getUserProfile);
  if (userId === profile.id) return <Navigate to="/profile" replace />;
  const missing = error instanceof ApiError && (error.status === 404 || error.status === 400);
  const friend = friends.find(({ user }) => user.id === userId);
  return (
    <section className="mx-auto flex w-full max-w-3xl flex-col gap-4 p-4 md:p-6">
      <header className="flex flex-col gap-1">
        <Link to="/friends" className="flex w-fit items-center gap-1 text-sm text-muted-foreground hover:underline"><ArrowLeft className="size-4" /> Back to friends</Link>
        <h1 className="font-heading text-3xl font-semibold">User Profile</h1>
      </header>
      {connectionsError && <p role="alert">Connections: {connectionsError} <Button variant="outline" onClick={() => void refresh()}>Retry</Button></p>}
      {loading ? <p role="status">Loading profile…</p> : error && !missing ? (
        <MainCard title="Profile unavailable"><p role="alert">{error.message}</p><Button variant="outline" onClick={retry}>Retry</Button></MainCard>
      ) : user ? (
        <MainCard title="Public profile">
          <div className="flex flex-col gap-4">
            <div className="flex items-center gap-4">
              <UserAvatar user={user} isOnline={presenceReady ? friend?.isOnline : undefined} large />
              <div className="min-w-0 flex-1">
                <h2 className="break-words font-heading text-xl font-medium">{user.displayName}</h2>
                {friend && (presenceReady ? <PresenceIndicator isOnline={friend.isOnline} /> : <p className="text-sm text-muted-foreground">Presence unavailable</p>)}
              </div>
            </div>
            <div className="border-t pt-4"><RelationshipActions key={user.id} userId={user.id} /></div>
          </div>
        </MainCard>
      ) : (
        <MainCard title="User not found">
          <div className="flex flex-col items-start gap-3">
            <p role="status" className="text-sm text-muted-foreground">This user is not available.</p>
            <Button asChild variant="outline" size="lg"><Link to="/friends?tab=search">Find people</Link></Button>
          </div>
        </MainCard>
      )}
    </section>
  );
}
