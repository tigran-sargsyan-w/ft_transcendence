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
  friends: Friendship[];
  requests: FriendRequests;
}

export type SearchRelationship = "all" | RelationshipStatus;
export type SearchSort = "name_asc" | "name_desc" | "newest" | "oldest";

export interface AdvancedSearchCriteria {
  search: string;
  relationship: SearchRelationship;
  sort: SearchSort;
  page: number;
  limit: number;
}

export interface AdvancedSearchResult {
  items: UserRef[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}
