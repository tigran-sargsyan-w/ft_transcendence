import { TeamOnlineCard } from "@/features/team/TeamOnlineCard";
import { DashboardIncidentsBanners } from "@/features/incidents/DashboardIncidentsBanners";
import { ActiveIncidents } from "@/features/incidents/dashboardCards/ActiveIncidents";
import { OpenIncidents } from "@/features/incidents/dashboardCards/OpenIncidents";
import { ResolvedIncidents } from "@/features/incidents/dashboardCards/ResolvedIncidents";
import { CriticalNodes } from "@/features/topology/dashboardCards/CriticalNodes";
import { ServicesDown } from "@/features/topology/dashboardCards/ServicesDown";
import { ServicesHealth } from "@/features/topology/dashboardCards/ServicesHealth";
import { ServicesImpacted } from "@/features/topology/dashboardCards/ServicesImpacted";
import { useIncidentList } from "@/features/incidents/useIncidentList";
import { incidentDashboardView } from "@/features/incidents/dashboard-state";
import { Button } from "@/components/ui/button";
import { WelcomeDashboardBanner } from "@/components/WelcomeDashboardBanner";
import { mockCriticalNodes } from "@/features/topology/mockCriticalNodes";
import { mockTeam } from "@/features/team/mockTeam";
import { useAuth } from "@/features/auth/AuthContext";
import { useTopology } from "@/features/topology/TopologyContext";
import { dashboardServiceView } from "@/features/dashboard/service-state";
import { mockTopology } from "@/features/topology/mockTopology";

export default function Dashboard() {
  const { auth } = useAuth();
  const topology = useTopology();
  const serviceView = dashboardServiceView(topology);
  const { refresh, ...incidentList } = useIncidentList();
  const { incidents, busy, notice, openCount, resolvedCount } = incidentDashboardView(incidentList);
  const displayName =
    auth.status === "authenticated" ? auth.user.displayName : "";

  return (
    <div className="flex flex-col gap-4 w-full p-4">
      <WelcomeDashboardBanner displayName={displayName} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p role={incidentList.error ? "alert" : "status"} className="text-sm text-muted-foreground">{notice}</p>
        <Button type="button" variant="outline" disabled={busy} onClick={() => void refresh()}>Refresh incidents</Button>
      </div>
      {incidents !== null && <DashboardIncidentsBanners incidents={incidents} />}
      <p className="text-xs text-muted-foreground">Impact, critical nodes and team cards still display demo data.</p>
      <div className="flex flex-col md:flex-row gap-4">
        <OpenIncidents count={openCount} />
        <ServicesDown view={serviceView} />
        <ServicesImpacted topology={mockTopology} />
        <ResolvedIncidents count={resolvedCount} />
      </div>
      <div className="flex flex-col md:flex-row gap-4">
        <div className="flex flex-col gap-4 md:w-3/5">
          <ActiveIncidents incidents={incidents} />
          <ServicesHealth view={serviceView} />
        </div>
        <div className="flex flex-col gap-4 md:w-2/5">
          <CriticalNodes criticalNodes={mockCriticalNodes} />
          <TeamOnlineCard team={mockTeam} />
        </div>
      </div>
    </div>
  );
}
