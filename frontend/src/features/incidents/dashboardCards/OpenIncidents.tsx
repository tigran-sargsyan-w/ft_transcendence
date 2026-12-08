import { StatCard } from "@/components/cards/StatCard";

export const OpenIncidents = ({ count }: { count: number | null }) => {
  return <StatCard title="Open incidents" value={count} description="Open status only" />;
};
