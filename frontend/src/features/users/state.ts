import type { RelationshipStatus, UserManagementState } from "./types";

export function getRelationshipStatus(
  state: UserManagementState,
  userId: string,
): RelationshipStatus {
  if (state.friends.some(({ user }) => user.id === userId)) return "friends";
  if (state.requests.incoming.some(({ user }) => user.id === userId))
    return "incoming";
  if (state.requests.outgoing.some(({ user }) => user.id === userId))
    return "outgoing";
  return "none";
}
