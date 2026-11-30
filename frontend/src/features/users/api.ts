import { api } from "../../services/api.ts";
import type { User, UserRef } from "@/types/user";
import type { AdvancedSearchResult, FriendRequest, FriendRequests, Friendship } from "./types";

export interface AcceptedFriendRequest {
  id: string;
  status: "accepted";
  user: UserRef;
  acceptedAt: string;
}

export const getUserProfile = (userId: string, signal?: AbortSignal) =>
  api<UserRef>(`/users/${encodeURIComponent(userId)}`, { signal });

export const updateProfile = (displayName: string) =>
  api<User>("/users/me", {
    method: "PATCH",
    body: JSON.stringify({ displayName: displayName.trim() }),
  });

export function searchUsers(query: string, signal?: AbortSignal) {
  const params = new URLSearchParams({ search: query.trim(), limit: "20" });
  return api<UserRef[]>(`/users?${params}`, { signal });
}

// The key is the encoded, validated query produced by advancedSearchKey.
export function searchAdvancedUsers(key: string, signal?: AbortSignal) {
  return api<AdvancedSearchResult>(`/users/search?${key}`, { signal });
}

export function uploadAvatar(file: File) {
  const body = new FormData();
  body.append("file", file);
  return api<User>("/users/me/avatar", { method: "POST", body });
}

export const deleteAvatar = () =>
  api<void>("/users/me/avatar", { method: "DELETE" });

export const getFriends = (signal?: AbortSignal) =>
  api<Friendship[]>("/users/me/friends", { signal });

export const getFriendRequests = (signal?: AbortSignal) =>
  api<FriendRequests>("/users/me/friend-requests", { signal });

export const sendFriendRequest = (targetUserId: string) =>
  api<FriendRequest>("/users/me/friend-requests", {
    method: "POST",
    body: JSON.stringify({ targetUserId }),
  });

export const acceptFriendRequest = (requestId: string) =>
  api<AcceptedFriendRequest>(
    `/users/me/friend-requests/${encodeURIComponent(requestId)}/accept`,
    { method: "POST" },
  );

export const deleteFriendRequest = (requestId: string) =>
  api<void>(`/users/me/friend-requests/${encodeURIComponent(requestId)}`, {
    method: "DELETE",
  });

export const removeFriend = (userId: string) =>
  api<void>(`/users/me/friends/${encodeURIComponent(userId)}`, {
    method: "DELETE",
  });
