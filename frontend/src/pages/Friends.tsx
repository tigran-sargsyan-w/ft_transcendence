import { Link, useSearchParams } from "react-router";
import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { MainCard } from "@/components/cards/MainCard";
import { MockNotice } from "@/features/users/components/MockNotice";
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
  const { friends, requests } = useUserManagement();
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
      <MockNotice />
      <div className="grid grid-cols-1 gap-3 min-[360px]:grid-cols-3">
        <MainCard title="Friends"><p className="text-2xl font-semibold tabular-nums">{friends.length}</p></MainCard>
        <MainCard title="Online"><p className="text-2xl font-semibold tabular-nums text-health-healthy">{online}</p></MainCard>
        <MainCard title="Requests"><p className="text-2xl font-semibold tabular-nums">{requests.incoming.length}</p><p className="text-muted-foreground">Incoming</p></MainCard>
      </div>
      <nav aria-label="Friend management" className="flex flex-wrap gap-2">
        {tabs.map(({ value, label }) => (
          <Button key={value} size="lg" variant={tab === value ? "default" : "outline"}
            aria-pressed={tab === value} onClick={() => setParams(value === "friends" ? {} : { tab: value })}>{label}</Button>
        ))}
      </nav>
      {tab === "friends" && <FriendList />}
      {tab === "requests" && <FriendRequests />}
      {tab === "search" && <UserSearch />}
    </section>
  );
}
