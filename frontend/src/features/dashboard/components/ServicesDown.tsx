import { StatCard } from "@/components/cards/StatCard";
import type { dashboardServiceView } from "@/features/dashboard/service-state";

export const ServicesDown = ({ view }: { view: ReturnType<typeof dashboardServiceView> }) => (
  <StatCard
    compact
    title="Services down"
    value={view.down}
    description={view.total === null ? "Unavailable" : `of ${view.total}${view.notice.current ? "" : " · last known"}`}
    tone={view.notice.current && view.down !== null && view.down > 0 ? "danger" : "default"}
  />
);
