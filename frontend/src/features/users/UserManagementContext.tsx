import { createContext, useContext } from "react";
import type { User } from "@/types/user";
import type { UserManagementState } from "./types";

interface UserManagementContextValue extends UserManagementState {
  profile: User;
  profileBusy: boolean;
  relationshipBusy: boolean;
  presenceReady: boolean;
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
  handleError: (error: unknown) => void;
  updateDisplayName: (displayName: string) => Promise<void>;
  updateAvatar: (file: File | null) => Promise<void>;
  sendFriendRequest: (userId: string) => Promise<void>;
  acceptFriendRequest: (requestId: string) => Promise<void>;
  declineFriendRequest: (requestId: string) => Promise<void>;
  cancelFriendRequest: (requestId: string) => Promise<void>;
  removeFriend: (userId: string) => Promise<void>;
}

export const UserManagementContext =
  createContext<UserManagementContextValue | null>(null);

export function useUserManagement() {
  const context = useContext(UserManagementContext);
  if (!context)
    throw new Error("useUserManagement must be used inside UserManagementProvider");
  return context;
}
