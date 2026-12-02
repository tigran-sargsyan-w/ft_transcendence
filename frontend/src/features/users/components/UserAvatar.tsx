import {
  Avatar,
  AvatarBadge,
  AvatarFallback,
  AvatarImage,
} from "@/components/ui/avatar";
import { getInitial } from "@/lib/user";
import { cn } from "@/lib/utils";
import { avatarSource } from "../avatar";
import type { UserRef } from "@/types/user";

interface UserAvatarProps {
  user: UserRef & { updatedAt?: string };
  isOnline?: boolean;
  large?: boolean;
}

export function UserAvatar({ user, isOnline, large }: UserAvatarProps) {
  return (
    <Avatar size="lg" className={cn(large && "size-20")}>
      <AvatarImage src={avatarSource(user)} alt={user.displayName} />
      <AvatarFallback className={cn(large && "text-2xl")}>
        {getInitial(user)}
      </AvatarFallback>
      {isOnline !== undefined && (
        <AvatarBadge
          aria-hidden="true"
          className={isOnline ? "bg-health-healthy" : "bg-muted-foreground"}
        />
      )}
    </Avatar>
  );
}
