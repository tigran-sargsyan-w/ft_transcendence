import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar";
import type { UserRef } from "@/types/user";
import { getInitial } from "@/lib/user";
import { Badge } from "@/components/ui/badge";

interface ParticipantItemListProps {
  user: UserRef;
  isCommander?: boolean;
}

export const ParticipantItemList = ({
  user,
  isCommander,
}: ParticipantItemListProps) => {
  const avatar = user.avatarUrl ?? undefined;
  const displayName = user.displayName;
  const initial = getInitial(user);

  return (
    <div className="flex justify-between items-center gap-2 w-full">
      <div className="flex items-center gap-2">
        <Avatar>
          <AvatarImage src={avatar} alt={displayName} />
          <AvatarFallback>{initial}</AvatarFallback>
        </Avatar>
        <span>{displayName}</span>
      </div>
      {isCommander && <Badge variant="outline">Commander</Badge>}
    </div>
  );
};
