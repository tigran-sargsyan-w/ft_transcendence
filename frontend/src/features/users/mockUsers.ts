import type { UserRef } from "@/types/user";
import type { FriendRequest, UserManagementState } from "./types";

const mockUsers: UserRef[] = [
  "Alex Morgan",
  "Emma Laurent",
  "David Chen",
  "Sarah Wilson",
  "James Martin",
  "Sofia Rossi",
  "Daniel Weber",
].map((displayName, index) => ({
  id: `00000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`,
  displayName,
  avatarUrl: null,
}));

export function createMockUserManagementState(
  currentUserId: string,
): UserManagementState {
  const users = mockUsers.map((user) => ({ ...user }));
  const [alex, emma, david, sarah, james] = users;
  const incoming: FriendRequest[] = [
    {
      id: "20000000-0000-4000-8000-000000000001",
      user: sarah,
      status: "pending",
      direction: "incoming",
      createdAt: "2026-11-26T15:00:00.000Z",
    },
  ];
  const outgoing: FriendRequest[] = [
    {
      id: "20000000-0000-4000-8000-000000000002",
      user: james,
      status: "pending",
      direction: "outgoing",
      createdAt: "2026-11-27T11:00:00.000Z",
    },
  ];

  return {
    users: users.filter((user) => user.id !== currentUserId),
    friends: [alex, emma, david]
      .map((user, index) => ({
        id: `10000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`,
        user,
        friendsSince: "2026-11-20T10:00:00.000Z",
        isOnline: index < 2,
      }))
      .filter((friend) => friend.user.id !== currentUserId),
    requests: {
      incoming: incoming.filter((request) => request.user.id !== currentUserId),
      outgoing: outgoing.filter((request) => request.user.id !== currentUserId),
    },
  };
}
