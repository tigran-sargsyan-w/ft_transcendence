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
import { useTopologyAnalysis } from "@/features/topology/useTopologyAnalysis";
import { dashboardCriticalView } from "@/features/dashboard/critical-state";
import { useUserManagement } from "@/features/users/UserManagementContext";
import { dashboardPresenceView } from "@/features/dashboard/presence-state";
import { useAuth } from "@/features/auth/AuthContext";
import { useTopology } from "@/features/topology/TopologyContext";
import { dashboardServiceView } from "@/features/dashboard/service-state";

export default function Dashboard() {
  const { auth } = useAuth();
  const userManagement = useUserManagement();
  const presenceView = dashboardPresenceView(userManagement);
  const topology = useTopology();
  const serviceView = dashboardServiceView(topology);
  const { analysis, run } = useTopologyAnalysis(topology);
  const criticalView = dashboardCriticalView(analysis.slots.critical_nodes, topology, analysis.rateLimited);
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
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <OpenIncidents count={openCount} />
        <ServicesDown view={serviceView} />
        <ServicesImpacted list={incidentList} topology={topology} slot={analysis.slots.blast_radius}
          rateLimited={analysis.rateLimited} onRun={(seeds) => void run("blast_radius", seeds)} />
        <ResolvedIncidents count={resolvedCount} />
      </div>
      <div className="flex flex-col md:flex-row gap-4">
        <div className="flex flex-col gap-4 md:w-3/5">
          <ActiveIncidents incidents={incidents} />
          <ServicesHealth view={serviceView} />
        </div>
        <div className="flex flex-col gap-4 md:w-2/5">
          <CriticalNodes view={criticalView} rateLimited={analysis.rateLimited} onRefresh={() => void run("critical_nodes")} />
          <TeamOnlineCard view={presenceView} />
        </div>
      </div>
    </div>
  );
}
