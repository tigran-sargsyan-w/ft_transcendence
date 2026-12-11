import { Button } from "@/components/ui/button";
import type { GraphMode } from "../graph-presentation";

export function GraphViewToggle({ mode, onChange }: { mode: GraphMode; onChange: (mode: GraphMode) => void }) {
  return (
    <div role="group" aria-label="Graph view" className="flex flex-wrap gap-2">
      <Button type="button" size="sm" variant={mode === "services" ? "default" : "outline"}
        aria-pressed={mode === "services"} onClick={() => onChange("services")}>Services</Button>
      <Button type="button" size="sm" variant={mode === "full" ? "default" : "outline"}
        aria-pressed={mode === "full"} onClick={() => onChange("full")}>Full infrastructure</Button>
    </div>
  );
}
