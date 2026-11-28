import { MainCard } from "@/components/cards/MainCard";
import { AvatarEditor } from "@/features/users/components/AvatarEditor";
import { ProfileForm } from "@/features/users/components/ProfileForm";
import { MockNotice } from "@/features/users/components/MockNotice";

export default function Profile() {
  return (
    <section className="mx-auto flex w-full max-w-5xl flex-col gap-4 p-4 md:p-6">
      <header className="flex flex-col gap-1">
        <h1 className="font-heading text-3xl font-semibold">My Profile</h1>
        <p className="text-sm text-muted-foreground">Manage your personal information and account.</p>
      </header>
      <MockNotice />
      <div className="grid min-w-0 gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)]">
        <MainCard title="Profile avatar" className="min-w-0"><AvatarEditor /></MainCard>
        <MainCard title="Account information" className="min-w-0"><ProfileForm /></MainCard>
      </div>
    </section>
  );
}
