import { useReducer, useState, type ReactNode } from "react";
import { useAuth } from "@/features/auth/AuthContext";
import type { User } from "@/types/user";
import { createMockUserManagementState } from "./mockUsers";
import { userManagementReducer } from "./state";
import { UserManagementContext } from "./UserManagementContext";

function MockUserManagement({
  user,
  children,
}: {
  user: User;
  children: ReactNode;
}) {
  const [state, dispatch] = useReducer(
    userManagementReducer,
    user.id,
    createMockUserManagementState,
  );
  // Keep the authenticated identity and session untouched. Only these local
  // preview fields are editable until the real API integration is ready.
  const [displayName, setDisplayName] = useState<string | undefined>();
  const [avatarUrl, setAvatarUrl] = useState<string | null | undefined>();
  const profile = {
    ...user,
    displayName: displayName ?? user.displayName,
    avatarUrl: avatarUrl === undefined ? user.avatarUrl : avatarUrl,
  };

  function updateDisplayName(value: string) {
    const name = value.trim();
    if (name.length >= 1 && name.length <= 64) setDisplayName(name);
  }

  return (
    <UserManagementContext.Provider
      value={{
        ...state,
        profile,
        updateDisplayName,
        updateAvatar: setAvatarUrl,
        sendFriendRequest: (userId) =>
          dispatch({
            type: "send",
            userId,
            id: crypto.randomUUID(),
            at: new Date().toISOString(),
          }),
        acceptFriendRequest: (requestId) =>
          dispatch({
            type: "accept",
            requestId,
            id: crypto.randomUUID(),
            at: new Date().toISOString(),
          }),
        declineFriendRequest: (requestId) => dispatch({ type: "decline", requestId }),
        cancelFriendRequest: (requestId) => dispatch({ type: "cancel", requestId }),
        removeFriend: (userId) => dispatch({ type: "remove", userId }),
      }}
    >
      {children}
    </UserManagementContext.Provider>
  );
}

export function UserManagementProvider({ children }: { children: ReactNode }) {
  const { auth } = useAuth();
  if (auth.status !== "authenticated") return null;
  // Remount on identity changes; mock state never crosses account boundaries.
  return (
    <MockUserManagement key={auth.user.id} user={auth.user}>
      {children}
    </MockUserManagement>
  );
}
