import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { IncidentParticipant } from "../type";
import { ParticipantItemList } from "./ParticipantItemList";

interface IncidentParticipantsProps {
  participants: IncidentParticipant[];
}

export const IncidentParticipants = ({
  participants,
}: IncidentParticipantsProps) => {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Participants</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="flex flex-col gap-2">
          {participants.map((participant) => (
            <ParticipantItemList
              key={participant.user.id}
              participant={participant}
            />
          ))}
        </div>
      </CardContent>
    </Card>
  );
};
