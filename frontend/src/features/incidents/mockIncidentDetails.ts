import type { UserRef } from "@/types/user";
import type { Incident, IncidentSummary } from "./type";
import { mockIncidents } from "./mockIncidents";

const users = {
  nathan: { id: "usr-001", displayName: "Nathan", avatarUrl: null },
  camille: { id: "usr-002", displayName: "Camille", avatarUrl: null },
  tigran: { id: "usr-003", displayName: "Tigran", avatarUrl: null },
  pa: { id: "usr-004", displayName: "PA", avatarUrl: null },
} satisfies Record<string, UserRef>;

const summaryOf = (id: string): IncidentSummary => {
  const summary = mockIncidents.find((i) => i.id === id);
  if (!summary) throw new Error(`Unknown mock incident: ${id}`);
  return summary;
};

export const mockIncidentDetails: Incident[] = [
  {
    ...summaryOf("inc-0043"),
    version: 2,
    participants: [
      { user: users.nathan, role: "commander" },
      { user: users.pa, role: "responder" },
      { user: users.camille, role: "observer" },
    ],
    statusHistory: [{ status: "open", at: "2026-11-09T10:05:00Z" }],
    myRole: "responder",
  },
  {
    ...summaryOf("inc-0042"),
    version: 5,
    participants: [
      { user: users.nathan, role: "commander" },
      { user: users.tigran, role: "responder" },
      { user: users.pa, role: "responder" },
      { user: users.camille, role: "observer" },
    ],
    statusHistory: [
      { status: "open", at: "2026-11-09T08:12:00Z" },
      { status: "investigating", at: "2026-11-09T08:20:00Z" },
    ],
    myRole: "responder",
  },
  {
    ...summaryOf("inc-0041"),
    version: 3,
    participants: [
      { user: users.camille, role: "commander" },
      { user: users.nathan, role: "responder" },
    ],
    statusHistory: [
      { status: "open", at: "2026-11-09T06:47:00Z" },
      { status: "investigating", at: "2026-11-09T07:02:00Z" },
    ],
    myRole: null,
  },
  {
    ...summaryOf("inc-0040"),
    version: 1,
    participants: [{ user: users.pa, role: "commander" }],
    statusHistory: [{ status: "open", at: "2026-11-09T09:30:00Z" }],
    myRole: "commander",
  },
  {
    ...summaryOf("inc-0039"),
    version: 4,
    participants: [
      { user: users.tigran, role: "commander" },
      { user: users.pa, role: "observer" },
    ],
    statusHistory: [
      { status: "open", at: "2026-11-08T14:05:00Z" },
      { status: "investigating", at: "2026-11-08T14:12:00Z" },
      { status: "resolved", at: "2026-11-08T15:20:00Z" },
    ],
    myRole: "observer",
  },
];
