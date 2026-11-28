import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useAuth } from "@/features/auth/AuthContext";
import { getMe } from "@/features/auth/auth";
import { ApiError } from "@/services/api";
import type { User } from "@/types/user";
import * as users from "./api";
import type { UserManagementState } from "./types";
import { UserManagementContext } from "./UserManagementContext";

const REFRESH_INTERVAL_MS = 10_000;

function AuthenticatedUserManagement({ user, children }: { user: User; children: ReactNode }) {
  const { updateCurrentUser } = useAuth();
  const userId = user.id;
  const [state, setState] = useState<UserManagementState>({ friends: [], requests: { incoming: [], outgoing: [] } });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [profileBusy, setProfileBusy] = useState(false);
  const [relationshipBusy, setRelationshipBusy] = useState(false);
  const profileLock = useRef(false);
  const relationshipLock = useRef(false);
  const active = useRef(false);
  const snapshot = useRef<AbortController | null>(null);

  const handleError = useCallback((error: unknown) => {
    if (active.current && error instanceof ApiError && error.status === 401)
      updateCurrentUser(userId, null);
  }, [updateCurrentUser, userId]);

  const refresh = useCallback(async () => {
    if (!active.current) return;
    snapshot.current?.abort();
    const controller = new AbortController();
    snapshot.current = controller;
    try {
      const [friends, requests] = await Promise.all([
        users.getFriends(controller.signal), users.getFriendRequests(controller.signal),
      ]);
      if (controller.signal.aborted || !active.current) return;
      setState({ friends, requests });
      setError(null);
    } catch (error) {
      if (controller.signal.aborted || !active.current) return;
      handleError(error);
      setError(error instanceof Error ? error.message : "Cannot load connections.");
    } finally {
      if (snapshot.current === controller) snapshot.current = null;
      if (!controller.signal.aborted && active.current) setLoading(false);
    }
  }, [handleError]);

  useEffect(() => {
    active.current = true;
    void refresh();
    // The backend has presence events, but no friendship change events yet.
    // Refresh periodically and on focus so changes by another account appear.
    const tick = () => {
      if (!document.hidden && !relationshipLock.current && !snapshot.current) void refresh();
    };
    const timer = window.setInterval(tick, REFRESH_INTERVAL_MS);
    window.addEventListener("focus", tick);
    document.addEventListener("visibilitychange", tick);
    return () => {
      active.current = false;
      snapshot.current?.abort();
      window.clearInterval(timer);
      window.removeEventListener("focus", tick);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [refresh]);

  async function updateAccount(operation: () => Promise<User>) {
    if (profileLock.current) throw new Error("A profile update is already in progress.");
    profileLock.current = true;
    setProfileBusy(true);
    try {
      const updated = await operation();
      if (active.current) updateCurrentUser(userId, updated);
    } catch (error) {
      handleError(error);
      throw error;
    } finally {
      profileLock.current = false;
      if (active.current) setProfileBusy(false);
    }
  }

  async function mutateRelationship(operation: () => Promise<unknown>) {
    if (relationshipLock.current) throw new Error("A friendship update is already in progress.");
    relationshipLock.current = true;
    setRelationshipBusy(true);
    snapshot.current?.abort();
    try {
      await operation();
    } catch (error) {
      handleError(error);
      throw error;
    } finally {
      // Refresh even after a conflict or a stale request ID.
      if (active.current) await refresh();
      relationshipLock.current = false;
      if (active.current) setRelationshipBusy(false);
    }
  }

  return (
    <UserManagementContext.Provider value={{
      ...state, profile: user, profileBusy, relationshipBusy, loading, error, refresh, handleError,
      updateDisplayName: (name) => updateAccount(() => users.updateProfile(name)),
      updateAvatar: (file) => updateAccount(async () => {
        if (file) return users.uploadAvatar(file);
        await users.deleteAvatar();
        return getMe();
      }),
      sendFriendRequest: (id) => mutateRelationship(() => users.sendFriendRequest(id)),
      acceptFriendRequest: (id) => mutateRelationship(() => users.acceptFriendRequest(id)),
      declineFriendRequest: (id) => mutateRelationship(() => users.deleteFriendRequest(id)),
      cancelFriendRequest: (id) => mutateRelationship(() => users.deleteFriendRequest(id)),
      removeFriend: (id) => mutateRelationship(() => users.removeFriend(id)),
    }}>
      {children}
    </UserManagementContext.Provider>
  );
}

export function UserManagementProvider({ children }: { children: ReactNode }) {
  const { auth } = useAuth();
  if (auth.status !== "authenticated") return null;
  return (
    <AuthenticatedUserManagement key={auth.user.id} user={auth.user}>
      {children}
    </AuthenticatedUserManagement>
  );
}
