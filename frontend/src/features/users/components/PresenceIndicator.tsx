export function PresenceIndicator({ isOnline }: { isOnline: boolean }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
      <span aria-hidden="true" className={`size-2 rounded-full ${isOnline ? "bg-health-healthy" : "bg-muted-foreground"}`} />
      {isOnline ? "Online" : "Offline"}
    </span>
  );
}
