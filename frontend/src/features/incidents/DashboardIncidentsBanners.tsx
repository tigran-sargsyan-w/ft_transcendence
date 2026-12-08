import { IncidentBannerDashboard } from "./components/IncidentBannerDashboard";
import type { IncidentSummary } from "./type";
import { criticalDashboardIncidents } from "./dashboard-state";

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
