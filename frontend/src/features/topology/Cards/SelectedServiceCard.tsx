import { MainCard } from "@/components/cards/MainCard";
import { Button } from "@/components/ui/button";
import type { GraphNode } from "../types";
import { Badge } from "@/components/ui/badge";
import { getServiceDetails } from "../utils";
import { Progress } from "@/components/ui/progress";
import { getCriticalityLevel, criticalityStyles } from "../criticaly";
import type { IncidentSummary } from "@/features/incidents/type";
import { IncidentBannerTopology } from "@/features/incidents/components/IncidentBannerTopology";

interface SelectedServiceCardProps {
  service: GraphNode | undefined;
  criticality: number | undefined;
  dependances: string[] | undefined;
  usedBy: string[] | undefined;
  runningIncidents?: IncidentSummary[];
  environmentId?: string;
  onRunBlastRadius?: () => void;
}

export const SelectedServiceCard = ({
  service,
  criticality,
  dependances,
  usedBy,
  runningIncidents,
  environmentId,
  onRunBlastRadius,
}: SelectedServiceCardProps) => {
  if (!service) {
    return (
      <MainCard title="Selected service" className="flex-2/5">
        <p className="text-muted-foreground">No service selected</p>
      </MainCard>
    );
  }

  const details = getServiceDetails(service);
  const style = criticality === undefined ? undefined : criticalityStyles[getCriticalityLevel(criticality)];

  return (
    <MainCard title="Selected service" className="flex-2/5">
      <div className="flex flex-col gap-2">
        <div className="flex justify-between">
          <span className="text-xl font-bold">{details.name}</span>
          <Badge variant={details.status} className="uppercase">
            {details.status}
          </Badge>
        </div>
        <div className="flex flex-col gap-2">
          {runningIncidents
            ? runningIncidents.map((i) => (
                <IncidentBannerTopology key={i.id} incident={i} />
              ))
            : null}
        </div>
        <div className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2">
          <span className="text-muted-foreground">Compose project</span>
          <span className="break-all">{details.composeProject ?? "Unavailable"}</span>
          <span className="text-muted-foreground">Image</span>
          <span className="break-all">{details.image ?? "Unavailable"}</span>
          <span className="text-muted-foreground">Environment</span>
          <span className="break-all">{environmentId ?? "Unavailable"}</span>
          <span className="text-muted-foreground">Last event</span>
          <span>Unavailable</span>
        </div>
        <div className="flex flex-col">
          <div className="flex justify-between">
            <span className="text-muted-foreground">Criticality</span>
            <span>{criticality?.toFixed(2) ?? "Unavailable"}</span>
          </div>
          {criticality !== undefined && (
            <Progress value={criticality * 100} className={style?.bar} />
          )}
        </div>
        <div className="flex flex-col gap-1.5">
          <span className="font-semibold">Depends on</span>
          <div className="flex flex-wrap gap-2">
            {dependances?.length === 0 && <span className="text-muted-foreground">None</span>}
            {dependances?.map((d, index) => (
              <Badge variant="outline" key={index}>
                {d}
              </Badge>
            ))}
          </div>
        </div>
        <div className="flex flex-col gap-1.5">
          <span className="font-semibold">Used by</span>
          <div className="flex flex-wrap gap-2">
            {usedBy?.length === 0 && <span className="text-muted-foreground">None</span>}
            {usedBy?.map((d, index) => (
              <Badge variant="outline" key={index}>
                {d}
              </Badge>
            ))}
          </div>
        </div>
        <div className="flex flex-wrap gap-2 items-start">
          <div className="flex flex-col gap-1 items-center">
            <Button variant="outline" disabled aria-describedby="log-viewing-note">View logs</Button>
            <span id="log-viewing-note" className="text-xs text-muted-foreground">Coming soon</span>
          </div>
          <Button disabled={!onRunBlastRadius} onClick={onRunBlastRadius}>Run blast radius</Button>
        </div>
      </div>
    </MainCard>
  );
};
