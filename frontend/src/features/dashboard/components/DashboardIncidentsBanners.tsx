import { IncidentBannerDashboard } from "./IncidentBannerDashboard";
import type { IncidentSummary } from "@/features/incidents/types";
import { criticalDashboardIncidents } from "../incident-state";

interface DashboardIncidentsBannersProps {
  incidents: IncidentSummary[];
}

export const DashboardIncidentsBanners = ({
  incidents,
}: DashboardIncidentsBannersProps) => {
  return (
    <div className="flex flex-col gap-2">
      {criticalDashboardIncidents(incidents)
        .map((i) => {
          return <IncidentBannerDashboard key={i.id} incident={i} />;
        })}
    </div>
  );
};
