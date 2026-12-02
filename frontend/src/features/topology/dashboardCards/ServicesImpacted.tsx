import { StatCard } from "@/components/cards/StatCard";
import type { TopologySnapshot } from "../types";
import { getImpactedServices } from "../utils";
import { mockBlastRadiusAnalysis } from "../mockBlastRadiusAnalysis";

interface ServicesImpactedProps {
  topology: TopologySnapshot;
}

export const ServicesImpacted = ({ topology }: ServicesImpactedProps) => {
  const impactedServices = getImpactedServices(
    topology,
    mockBlastRadiusAnalysis,
  );
  const totalImpactedServices = impactedServices?.length;

  return (
    <StatCard
      title="Services impacted"
      value={totalImpactedServices ?? null}
      description="blast radius"
    />
  );
};
