import { MainCard } from "@/components/cards/MainCard";
import type { dashboardCriticalView } from "@/features/dashboard/critical-state";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import {
  criticalityStyles,
  getCriticalityLevel,
  getReasonLabel,
} from "@/features/topology/criticality";
import { Badge } from "@/components/ui/badge";

interface CriticalNodesProps {
  view: ReturnType<typeof dashboardCriticalView>;
  rateLimited: boolean;
  onRefresh: () => void;
}

export const CriticalNodes = ({ view, rateLimited, onRefresh }: CriticalNodesProps) => {

  return (
    <MainCard title="Critical Nodes" linkLabel="Open topology" linkTarget="/topology">
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p role="status" className="text-sm text-muted-foreground">{view.notice}</p>
          <Button type="button" variant="outline" size="sm" disabled={!view.canRun} onClick={onRefresh}>Refresh</Button>
        </div>
        {rateLimited && <p role="status" className="text-sm text-yellow-500">Analysis rate limit reached. Requests are paused for one minute.</p>}
        {view.revision && <p className="text-xs text-muted-foreground break-all">Revision: {view.revision} · Analyzed: {view.analyzedAt && new Date(view.analyzedAt).toLocaleString()}</p>}
        {view.top3?.length === 0 && <p className="text-sm text-muted-foreground">No nodes returned for this revision.</p>}
        {view.top3?.map((c, index) => {
          const level = getCriticalityLevel(c.score);
          const style = criticalityStyles[level];

          return (
            <div key={c.id} className="flex flex-col gap-2">
              <div className="flex flex-wrap justify-between gap-2">
                <strong className="min-w-0 break-words">
                  {index + 1} {c.label}
                </strong>
                <div className="flex gap-2">
                  {c.score.toFixed(2)}
                  <Badge variant={style.badge} className="uppercase">
                    {level}
                  </Badge>
                </div>
              </div>
              <Progress value={c.score * 100} className={`${style.bar}`} />
              <div className="flex flex-wrap gap-1">
                {[...new Set(c.reasons)].map((r) => (
                  <Badge key={r} variant="outline">
                    {getReasonLabel(r)}
                  </Badge>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </MainCard>
  );
};
