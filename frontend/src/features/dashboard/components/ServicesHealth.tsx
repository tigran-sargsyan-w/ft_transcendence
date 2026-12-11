import { MainCard } from "@/components/cards/MainCard";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { useState } from "react";
import type { NodeStatus } from "@/features/topology/types";
import { serviceHealthFilter, type dashboardServiceView } from "@/features/dashboard/service-state";

export const ServicesHealth = ({ view }: { view: ReturnType<typeof dashboardServiceView> }) => {
  const [selectedStatus, setSelectedStatus] = useState<NodeStatus | null>(null);
  const filtered = view.counts ? serviceHealthFilter(view.services, view.counts, selectedStatus) : null;

  return (
    <MainCard title="Services health" linkLabel="Open topology" linkTarget="/topology">
      <div className="flex flex-col gap-3">
        <p role="status" className={cn("text-sm", view.notice.current ? "text-muted-foreground" : "text-yellow-500")}>
          {view.notice.message}
        </p>
        {filtered && (
          <div role="group" aria-label="Service health filter" className="flex flex-wrap gap-2">
            {filtered.filters.map(({ status, count }) => (
              <Badge key={status ?? "all"} variant={status ?? "secondary"} asChild
                className={cn("h-auto cursor-pointer capitalize py-1", selectedStatus === status && "ring-2 ring-current")}>
                <button type="button" aria-pressed={selectedStatus === status} onClick={() => setSelectedStatus(status)}>
                  {status === null ? `All ${count}` : `${count} ${status}`}
                </button>
              </Badge>
            ))}
          </div>
        )}
        {!filtered || view.services.length === 0 ? (
          <p role="status" className="text-sm text-muted-foreground">{view.emptyMessage}</p>
        ) : filtered.visible.length === 0 ? (
          <p role="status" className="text-sm text-muted-foreground">No services match this filter. Select All to reset.</p>
        ) : (
          <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4">
            {filtered.visible.map((service) => (
              <li key={service.id} className="flex min-w-0 items-center justify-between gap-2 rounded-md border px-3 py-2">
                <span className="truncate text-sm font-medium" title={service.label}>{service.label}</span>
                <Badge variant={service.status} className="capitalize">{service.status}</Badge>
              </li>
            ))}
          </ul>
        )}
      </div>
    </MainCard>
  );
};
