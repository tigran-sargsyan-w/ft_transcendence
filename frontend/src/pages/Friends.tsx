import { Link, useSearchParams } from "react-router";
import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { MainCard } from "@/components/cards/MainCard";
import { FriendList } from "@/features/users/components/FriendList";
import { FriendRequests } from "@/features/users/components/FriendRequests";
import { UserSearch } from "@/features/users/components/UserSearch";
import { useUserManagement } from "@/features/users/UserManagementContext";

const tabs = [
  { value: "friends", label: "Friends" },
  { value: "requests", label: "Requests" },
  { value: "search", label: "Find people" },
] as const;

export default function Friends() {
  const { friends, requests, loading, error, refresh, presenceReady } = useUserManagement();
  const [params, setParams] = useSearchParams();
  const tab = tabs.find(({ value }) => value === params.get("tab"))?.value ?? "friends";
  const online = friends.filter((friend) => friend.isOnline).length;
  return (
    <section className="mx-auto flex w-full max-w-5xl flex-col gap-4 p-4 md:p-6">
      <header className="flex flex-col gap-1">
        <Link to="/profile" className="flex w-fit items-center gap-1 text-sm text-muted-foreground hover:underline"><ArrowLeft className="size-4" /> Back to profile</Link>
        <h1 className="font-heading text-3xl font-semibold">Friends</h1>
        <p className="text-sm text-muted-foreground">Manage your connections and discover other users.</p>
      </header>
      {loading && <p role="status">Loading connections…</p>}
      {error && <div role="alert" className="flex flex-wrap items-center gap-2 text-destructive">{error}<Button variant="outline" onClick={() => void refresh()}>Retry</Button></div>}
      <div className="grid grid-cols-1 gap-3 min-[360px]:grid-cols-3">
        <MainCard title="Friends"><p className="text-2xl font-semibold tabular-nums">{loading ? "—" : friends.length}</p></MainCard>
        <MainCard title="Online"><p className="text-2xl font-semibold tabular-nums text-health-healthy">{presenceReady ? online : "—"}</p></MainCard>
        <MainCard title="Requests"><p className="text-2xl font-semibold tabular-nums">{loading ? "—" : requests.incoming.length}</p><p className="text-muted-foreground">Incoming</p></MainCard>
      </div>
      {!presenceReady && !loading && <p role="status" className="text-sm text-muted-foreground">Live presence unavailable. Reconnecting or waiting for a fresh snapshot.</p>}
      <nav aria-label="Friend management" className="flex flex-wrap gap-2">
        {tabs.map(({ value, label }) => (
          <Button key={value} size="lg" variant={tab === value ? "default" : "outline"}
            aria-pressed={tab === value} onClick={() => setParams(value === "friends" ? {} : { tab: value })}>{label}</Button>
        ))}
      </nav>
      {!loading && !error && tab === "friends" && <FriendList />}
      {!loading && !error && tab === "requests" && <FriendRequests />}
      {tab === "search" && <UserSearch />}
    </section>
  );
}
