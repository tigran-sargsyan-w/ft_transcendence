import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useAuth } from "@/features/auth/AuthContext";
import { getMe } from "@/features/auth/auth";
import { ApiError } from "@/services/api";
import { RealtimeProvider } from "@/features/realtime/RealtimeProvider";
import { useRealtime } from "@/features/realtime/RealtimeContext";
import { applyPresenceChanges, readPresenceChange } from "./presence";
import type { User } from "@/types/user";
import * as users from "./api";
import type { UserManagementState } from "./types";
import { UserManagementContext } from "./UserManagementContext";

const REFRESH_INTERVAL_MS = 10_000;

function AuthenticatedUserManagement({ user, children }: { user: User; children: ReactNode }) {
  const { updateCurrentUser } = useAuth();
  const userId = user.id;
  const { socket, status } = useRealtime();
  const [presenceSnapshotId, setPresenceSnapshotId] = useState<string | undefined>();
  const presenceEvents = useRef<Map<string, boolean> | null>(null);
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
    const changes = new Map<string, boolean>();
    presenceEvents.current = changes;
    const connectionId = socket.connected ? socket.id : undefined;
    try {
      const [friends, requests] = await Promise.all([
        users.getFriends(controller.signal), users.getFriendRequests(controller.signal),
      ]);
      if (controller.signal.aborted || !active.current) return;
      setState({ friends: applyPresenceChanges(friends, changes), requests });
      setPresenceSnapshotId(socket.connected && socket.id === connectionId ? connectionId : undefined);
      setError(null);
    } catch (error) {
      if (controller.signal.aborted || !active.current) return;
      handleError(error);
      setError(error instanceof Error ? error.message : "Cannot load connections.");
    } finally {
      if (snapshot.current === controller) {
        snapshot.current = null;
        presenceEvents.current = null;
      }
      if (!controller.signal.aborted && active.current) setLoading(false);
    }
  }, [handleError, socket]);

  useEffect(() => {
    active.current = true;
    // Start after the effect has installed the presence listeners.
    const initial = window.setTimeout(() => {
      if (!snapshot.current) void refresh();
    }, 0);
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
      snapshot.current = null;
      presenceEvents.current = null;
      window.clearTimeout(initial);
      window.clearInterval(timer);
      window.removeEventListener("focus", tick);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [refresh]);

  useEffect(() => {
    function onPresence(message: unknown) {
      const change = readPresenceChange(message);
      if (!change) return;
      presenceEvents.current?.set(change.userId, change.isOnline);
      setState((current) => ({ ...current, friends: applyPresenceChanges(current.friends, new Map([[change.userId, change.isOnline]])) }));
    }
    function onConnect() {
      setPresenceSnapshotId(undefined);
      void refresh();
    }
    function onDisconnect() { setPresenceSnapshotId(undefined); }
    socket.on("presence:changed", onPresence);
    socket.on("connect", onConnect);
    socket.on("disconnect", onDisconnect);
    return () => {
      socket.off("presence:changed", onPresence);
      socket.off("connect", onConnect);
      socket.off("disconnect", onDisconnect);
    };
  }, [socket, refresh]);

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
      presenceReady: status === "connected" && Boolean(presenceSnapshotId) && presenceSnapshotId === socket.id && !error,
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
    <RealtimeProvider key={auth.user.id} userId={auth.user.id}>
      <AuthenticatedUserManagement user={auth.user}>
        {children}
      </AuthenticatedUserManagement>
    </RealtimeProvider>
  );
}
