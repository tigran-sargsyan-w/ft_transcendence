import { createContext, useContext } from "react";
import type { User } from "@/types/user";
import type { UserManagementState } from "./types";

interface UserManagementContextValue extends UserManagementState {
  profile: User;
  updateDisplayName: (displayName: string) => void;
  updateAvatar: (avatarUrl: string | null) => void;
  sendFriendRequest: (userId: string) => void;
  acceptFriendRequest: (requestId: string) => void;
  declineFriendRequest: (requestId: string) => void;
  cancelFriendRequest: (requestId: string) => void;
  removeFriend: (userId: string) => void;
}

export const UserManagementContext =
  createContext<UserManagementContextValue | null>(null);

export function useUserManagement() {
  const context = useContext(UserManagementContext);
  if (!context)
    throw new Error("useUserManagement must be used inside UserManagementProvider");
  return context;
}
