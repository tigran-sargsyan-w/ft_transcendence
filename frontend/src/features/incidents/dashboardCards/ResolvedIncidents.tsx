import { StatCard } from "@/components/cards/StatCard";

export const ResolvedIncidents = ({ count }: { count: number | null }) => {
  return <StatCard title="Resolved in last 7 days" value={count} description="" />;
};
