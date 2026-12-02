import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar";
import type { IncidentParticipant } from "../type";
import { getInitial } from "@/lib/user";
import { Badge } from "@/components/ui/badge";

interface ParticipantItemListProps {
  participant: IncidentParticipant;
}

export const ParticipantItemList = ({
  participant,
}: ParticipantItemListProps) => {
  const avatar = participant.user.avatarUrl ?? undefined;
  const displayName = participant.user.displayName;
  const initial = getInitial(participant.user);
  const role = participant.role;

  return (
    <div className="flex justify-between items-center gap-2 w-full">
      <div className="flex justify-between items-center gap-2">
        <Avatar>
          <AvatarImage src={avatar} alt={displayName} />
          <AvatarFallback>{initial}</AvatarFallback>
        </Avatar>
        <div className="flex flex-col">
          <span>{displayName}</span>
        </div>
      </div>
      <div>
        <Badge variant="outline">{role}</Badge>
      </div>
    </div>
  );
};
