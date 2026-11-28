import type { UserRef } from "@/types/user";
import type { RelationshipStatus, UserManagementState } from "./types";

export type UserManagementAction =
  | { type: "send"; userId: string; id: string; at: string }
  | { type: "accept"; requestId: string; id: string; at: string }
  | { type: "decline" | "cancel"; requestId: string }
  | { type: "remove"; userId: string };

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

export function searchUsers(users: UserRef[], query: string): UserRef[] {
  const term = query.trim().toLowerCase();
  if (term.length < 2 || term.length > 64) return [];
  return users
    .filter((user) => user.displayName.toLowerCase().includes(term))
    .slice(0, 20);
}

// Mock transitions mirror the backend contract: request IDs and user IDs
// are distinct, and a pending request is not an accepted friendship.
export function userManagementReducer(
  state: UserManagementState,
  action: UserManagementAction,
): UserManagementState {
  switch (action.type) {
    case "send": {
      const user = state.users.find(({ id }) => id === action.userId);
      if (!user || getRelationshipStatus(state, user.id) !== "none")
        return state;
      return {
        ...state,
        requests: {
          ...state.requests,
          outgoing: [
            ...state.requests.outgoing,
            {
              id: action.id,
              user,
              status: "pending",
              direction: "outgoing",
              createdAt: action.at,
            },
          ],
        },
      };
    }
    case "accept": {
      const request = state.requests.incoming.find(
        ({ id }) => id === action.requestId,
      );
      if (!request || getRelationshipStatus(state, request.user.id) !== "incoming")
        return state;
      return {
        ...state,
        friends: [
          ...state.friends,
          {
            id: action.id,
            user: request.user,
            friendsSince: action.at,
            isOnline: false,
          },
        ],
        requests: {
          ...state.requests,
          incoming: state.requests.incoming.filter(
            ({ id }) => id !== action.requestId,
          ),
        },
      };
    }
    case "decline":
    case "cancel": {
      const direction = action.type === "decline" ? "incoming" : "outgoing";
      if (!state.requests[direction].some(({ id }) => id === action.requestId))
        return state;
      return {
        ...state,
        requests: {
          ...state.requests,
          [direction]: state.requests[direction].filter(
            ({ id }) => id !== action.requestId,
          ),
        },
      };
    }
    case "remove":
      if (!state.friends.some(({ user }) => user.id === action.userId))
        return state;
      return {
        ...state,
        friends: state.friends.filter(({ user }) => user.id !== action.userId),
      };
  }
}
