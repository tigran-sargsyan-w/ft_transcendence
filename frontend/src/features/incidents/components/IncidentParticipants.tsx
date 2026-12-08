import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { UserRef } from "@/types/user";
import { ParticipantItemList } from "./ParticipantItemList";

interface IncidentParticipantsProps {
  participants: UserRef[];
  commander: UserRef;
}

export const IncidentParticipants = ({
  participants,
  commander,
}: IncidentParticipantsProps) => {
  const others = participants.filter((user) => user.id !== commander.id);

  return (
    <Card className="flex-1">
      <CardHeader>
        <CardTitle>Participants</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="flex flex-col gap-2">
          <ParticipantItemList user={commander} isCommander />
          {others.map((user) => (
            <ParticipantItemList key={user.id} user={user} />
          ))}
        </div>
      </CardContent>
    </Card>
  );
};
