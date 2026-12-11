import { MainCard } from "@/components/cards/MainCard";
import { Button } from "@/components/ui/button";
import { getReasonLabel } from "../criticality";
import type { AnalysisKind } from "../analysis-api.ts";
import { analysisFreshness, currentCriticalNodes, type AnalysisSlot, type AnalysisState } from "../analysis-state.ts";
import { isTopologyCurrent, type TopologySubscriptionState } from "../subscription.ts";

function AnalysisStatus({ slot, topology }: { slot: AnalysisSlot; topology: TopologySubscriptionState }) {
  const freshness = analysisFreshness(slot, topology);
  return (
    <div role="status" className="text-sm text-muted-foreground break-words">
      {slot.pending ? "Running analysis…" : slot.error ? `Analysis failed (${slot.error}).` : !slot.result ? "No result yet." : (
        <>
          <span className={freshness === "current" ? "" : "text-yellow-500"}>
            {freshness === "current" ? "Current" : freshness === "unverifiable" ? "Unverifiable — result cannot be trusted." : "Stale — run the analysis again."}
          </span>
          <span className="block break-all">Revision: {slot.result.topologyRevision}</span>
          <span className="block">Analyzed: {new Date(slot.result.analyzedAt).toLocaleString()}</span>
          {freshness !== "current" && <span className="block">Findings are hidden until an up-to-date analysis is available.</span>}
        </>
      )}
    </div>
  );
}

interface AnalysisCardProps {
  topology: TopologySubscriptionState;
  analysis: AnalysisState;
  seedId: string;
  onSeedChange: (id: string) => void;
  onRun: (kind: AnalysisKind, seeds?: readonly string[]) => void;
}

export function AnalysisCard({ topology, analysis, seedId, onSeedChange, onRun }: AnalysisCardProps) {
  const nodes = topology.graph?.nodes ?? [];
  const options = [...nodes].sort((a, b) => a.kind.localeCompare(b.kind) || a.label.localeCompare(b.label) || a.id.localeCompare(b.id));
  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  const label = (id: string) => nodeById.get(id)?.label ?? id;
  const { critical_nodes: critical, blast_radius: blast, attack_paths: attack } = analysis.slots;
  const canRun = isTopologyCurrent(topology) && !analysis.rateLimited;
  const hasSeed = nodeById.has(seedId);
  const criticalRows = currentCriticalNodes(critical, topology);
  const blastResult = analysisFreshness(blast, topology) === "current" ? blast.result?.results.blastRadius : undefined;
  const attackResult = analysisFreshness(attack, topology) === "current" ? attack.result?.results.attackPaths : undefined;
  const affected = blastResult?.affectedNodeIds.filter((id) => !blastResult.seedNodeIds.includes(id));

  return (
    <MainCard title="Infrastructure analyses">
      <div className="flex flex-col gap-4">
        {!isTopologyCurrent(topology) && <p className="text-sm text-yellow-500">Analyses require synchronized, non-stale topology.</p>}
        {analysis.rateLimited && <p role="status" className="text-sm text-yellow-500">Analysis rate limit reached. Requests are paused for one minute.</p>}
        <div className="flex flex-wrap gap-2 items-end">
          <label className="flex flex-col gap-1 min-w-0 flex-1 text-sm">
            Analysis seed
            <select className="w-full min-w-0 rounded-md border bg-background px-2 py-2" value={hasSeed ? seedId : ""}
              onChange={(event) => onSeedChange(event.target.value)} disabled={!canRun}>
              <option value="">Select an infrastructure node</option>
              {options.map((node) => <option key={node.id} value={node.id}>{node.label} ({node.kind}) — {node.id}</option>)}
            </select>
          </label>
          <Button disabled={!canRun || !hasSeed || blast.pending} onClick={() => onRun("blast_radius", [seedId])}>Run blast radius</Button>
          <Button disabled={!canRun || !hasSeed || attack.pending} onClick={() => onRun("attack_paths", [seedId])}>Run attack paths</Button>
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
          <div className="min-w-0 rounded-md border p-3 flex flex-col gap-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-semibold">Critical nodes</h3>
              <Button variant="outline" size="sm" disabled={!canRun || critical.pending} onClick={() => onRun("critical_nodes")}>Refresh</Button>
            </div>
            <AnalysisStatus slot={critical} topology={topology} />
            {criticalRows && (criticalRows.length === 0 ? <p className="text-sm">No nodes returned for this revision.</p> : (
              <ul className="max-h-64 overflow-auto divide-y text-sm">
                {criticalRows.map((row) => <li key={row.id} className="py-2 break-all">
                  <span className="font-medium">{row.label} — {row.score.toFixed(2)}</span>
                  <span className="block text-xs text-muted-foreground">{row.id}</span>
                  {row.reasons.length > 0 && <span className="block text-xs text-muted-foreground">{row.reasons.map(getReasonLabel).join(", ")}</span>}
                </li>)}
              </ul>
            ))}
          </div>
          <div className="min-w-0 rounded-md border p-3 flex flex-col gap-2">
            <h3 className="font-semibold">Blast radius</h3>
            <AnalysisStatus slot={blast} topology={topology} />
            {blast.seeds.length > 0 && <p className="text-xs text-muted-foreground break-all">Requested seed: {blast.seeds.join(", ")}</p>}
            {affected && (affected.length === 0 ? <p className="text-sm">No other affected nodes found for this seed.</p> : (
              <>
                <p className="text-sm">{affected.length} potentially affected nodes (excluding seed).</p>
                <ul className="max-h-64 overflow-auto divide-y text-sm">
                  {affected.map((id) => <li key={id} className="py-2 break-all">{label(id)} — depth {blastResult?.depthByNodeId[id]}<span className="block text-xs text-muted-foreground">{id}</span></li>)}
                </ul>
              </>
            ))}
          </div>
          <div className="min-w-0 rounded-md border p-3 flex flex-col gap-2">
            <h3 className="font-semibold">Attack paths</h3>
            <AnalysisStatus slot={attack} topology={topology} />
            {attack.seeds.length > 0 && <p className="text-xs text-muted-foreground break-all">Requested seed: {attack.seeds.join(", ")}</p>}
            {attackResult && (attackResult.paths.length === 0 ? <p className="text-sm">No paths returned within the analysis limits.</p> : (
              <>
                <p className="text-sm">{attackResult.paths.length} paths returned (maximum 20; depth limit 5).</p>
                <ol className="max-h-64 overflow-auto divide-y text-sm">
                  {attackResult.paths.map((path, index) => <li key={index} className="py-2 break-words">
                    {path.nodeIds.map(label).join(" → ")}
                    <span className="block text-xs text-muted-foreground break-all">{path.nodeIds.join(" → ")}</span>
                    <span className="block text-xs text-muted-foreground">Score: {path.score.toFixed(2)}</span>
                  </li>)}
                </ol>
              </>
            ))}
          </div>
        </div>
        <p className="text-xs text-muted-foreground">Analyses describe potential impact and paths in the topology, not confirmed incidents or attacks.</p>
      </div>
    </MainCard>
  );
}
