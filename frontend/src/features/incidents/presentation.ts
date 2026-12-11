import type { UserRef } from "../../types/user.ts";
import type { TimelineKind } from "./types.ts";

// Keep the event marker, label and filter in the same color family. The
// selected filter also has a stronger outline and a marker, not color alone.
export const timelineStyles: Record<TimelineKind | "all", { dot: string; text: string; pill: string }> = {
  all: { dot: "bg-gray-400 ring-gray-400", text: "text-gray-400", pill: "bg-gray-500/15 ring-gray-500/35" },
  status_change: { dot: "bg-blue-400 ring-blue-400", text: "text-blue-400", pill: "bg-blue-500/15 ring-blue-500/35" },
  severity_change: { dot: "bg-amber-400 ring-amber-400", text: "text-amber-400", pill: "bg-amber-500/15 ring-amber-500/35" },
  action: { dot: "bg-emerald-400 ring-emerald-400", text: "text-emerald-400", pill: "bg-emerald-500/15 ring-emerald-500/35" },
  note: { dot: "bg-zinc-400 ring-zinc-400", text: "text-zinc-400", pill: "bg-zinc-500/15 ring-zinc-500/35" },
  infra_event: { dot: "bg-red-400 ring-red-400", text: "text-red-400", pill: "bg-red-500/15 ring-red-500/35" },
  analysis: { dot: "bg-violet-400 ring-violet-400", text: "text-violet-400", pill: "bg-violet-500/15 ring-violet-500/35" },
};

// UUIDs remain the selection keys. Only ambiguous display names need a
// disambiguator; widen it if even the short suffix is shared.
export function commanderChoices(users: UserRef[], selected: UserRef) {
  const byId = new Map(users.map((user) => [user.id, user]));
  if (!byId.has(selected.id)) byId.set(selected.id, selected);
  const candidates = [...byId.values()];
  const nameKey = (user: UserRef) => user.displayName.trim().toLowerCase();
  function label(user: UserRef) {
    const peers = candidates.filter((candidate) => nameKey(candidate) === nameKey(user));
    if (peers.length <= 1) return user.displayName;
    const suffix = user.id.slice(-8);
    const distinct = peers.every((peer) => peer.id === user.id || peer.id.slice(-8) !== suffix);
    return `${user.displayName} · ${distinct ? suffix : user.id}`;
  }
  return { options: users.map((user) => ({ user, label: label(user) })), selectedLabel: label(selected) };
}
