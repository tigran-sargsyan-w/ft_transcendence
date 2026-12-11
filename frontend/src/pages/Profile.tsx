import { Link } from "react-router";
import { ChevronRight, Users } from "lucide-react";
import { MainCard } from "@/components/cards/MainCard";
import { Button } from "@/components/ui/button";
import { AvatarEditor } from "@/features/users/components/AvatarEditor";
import { GitHubConnections } from "@/features/auth/components/GitHubConnections";
import { TwoFactorSettings } from "@/features/auth/components/TwoFactorSettings";
import { ProfileForm } from "@/features/users/components/ProfileForm";

export default function Profile() {
  return (
    <section className="mx-auto flex w-full max-w-5xl flex-col gap-4 p-4 md:p-6">
      <header className="flex flex-col gap-1">
        <h1 className="font-heading text-3xl font-semibold">My Profile</h1>
        <p className="text-sm text-muted-foreground">Manage your personal information and account.</p>
      </header>
      <div className="grid min-w-0 gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)]">
        <MainCard title="Profile avatar" className="min-w-0"><AvatarEditor /></MainCard>
        <MainCard title="Account information" className="min-w-0"><ProfileForm /></MainCard>
      </div>
      <MainCard title="Sign-in methods"><GitHubConnections /></MainCard>
      <MainCard title="Two-factor authentication"><TwoFactorSettings /></MainCard>
      <MainCard title="Connections">
        <div className="flex flex-wrap items-center gap-3">
          <Users className="size-6" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium">Friends</p>
            <p className="text-muted-foreground">Manage your connections and friend requests.</p>
          </div>
          <Button asChild variant="outline" size="lg">
            <Link to="/friends">View friends <ChevronRight /></Link>
          </Button>
        </div>
      </MainCard>
    </section>
  );
}
