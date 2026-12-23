import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Link } from "react-router";
import { logoutUser } from "@/features/auth/api";
import { useState } from "react";
import { getInitial } from "@/lib/user";
import { avatarSource } from "@/features/users/avatar";
import { useAuth } from "@/features/auth/AuthContext";

export function UserMenu() {
  const { auth, updateCurrentUser } = useAuth();
  const [logoutState, setLogoutState] = useState<"idle" | "pending" | "failed">("idle");

  if (auth.status !== "authenticated") return null;

  const userId = auth.user.id;
  const avatar = avatarSource(auth.user);
  const initial = getInitial(auth.user);

  async function handleLogout(event: Event) {
    // Keep the menu open so a failed request can be retried in place.
    event.preventDefault();
    if (logoutState === "pending") return;
    setLogoutState("pending");
    try {
      await logoutUser();
      updateCurrentUser(userId, null);
    } catch {
      setLogoutState("failed");
    }
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger>
        <Avatar>
          <AvatarImage src={avatar} alt={auth.user.displayName} />
          <AvatarFallback>{initial}</AvatarFallback>
        </Avatar>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuLabel>My Account</DropdownMenuLabel>
        <DropdownMenuItem asChild>
          <Link to="/profile">Profile</Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link to="/friends">Friends</Link>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem disabled={logoutState === "pending"} onSelect={handleLogout}>
          {logoutState === "pending" ? "Logging out…" : "Log out"}
        </DropdownMenuItem>
        {logoutState === "failed" && (
          <p role="alert" className="px-2 py-1 text-xs text-destructive">
            Could not confirm logout. Please try again.
          </p>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
