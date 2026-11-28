import type { UserRef } from "@/types/user";

export interface Friendship {
  id: string;
  user: UserRef;
  friendsSince: string;
  isOnline: boolean;
}

export interface FriendRequest {
  id: string;
  user: UserRef;
  status: "pending";
  direction: "incoming" | "outgoing";
  createdAt: string;
}

export interface FriendRequests {
  incoming: FriendRequest[];
  outgoing: FriendRequest[];
}

export type RelationshipStatus = "none" | "friends" | "incoming" | "outgoing";

export interface UserManagementState {
  users: UserRef[];
  friends: Friendship[];
  requests: FriendRequests;
}
