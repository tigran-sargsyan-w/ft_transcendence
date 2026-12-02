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
import { logoutUser } from "@/features/auth/auth";
import { useNavigate } from "react-router";
import { getInitial } from "@/lib/user";
import { avatarSource } from "@/features/users/avatar";
import { useAuth } from "@/features/auth/AuthContext";

export function UserMenu() {
  let navigate = useNavigate();

  const { auth, setUser } = useAuth();

  if (auth.status !== "authenticated") return null;

  const avatar = avatarSource(auth.user);
  const initial = getInitial(auth.user);

  async function handleLogout() {
    try {
      await logoutUser();
      setUser(null);
      navigate("/");
    } catch (error) {
      console.error("Logout failed", error);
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
        <DropdownMenuItem asChild>
          <Link to="/organization">Organization</Link>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={handleLogout}>Log out</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
