import type { ReactNode } from "react";
import { Card, CardHeader, CardTitle, CardContent } from "../ui/card";
import { toneClasses } from "./statTones";

interface StatCardProps {
  title: string;
  value: number | string | null;
  description?: string;
  tone?: keyof typeof toneClasses;
  compact?: boolean;
  action?: ReactNode;
}

export const StatCard = ({
  title,
  value,
  description,
  tone = "default",
  compact = false,
  action,
}: StatCardProps) => {
  if (compact) {
    return (
      <Card className="min-w-0 gap-2">
        <CardHeader className="lg:min-h-10">
          <CardTitle>{title}</CardTitle>
        </CardHeader>
        <CardContent className="flex min-w-0 flex-col gap-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <strong className={`text-3xl font-bold tabular-nums ${toneClasses[tone]}`}>{value ?? "—"}</strong>
            {action}
          </div>
          {description && <span role="status" title={description} className="line-clamp-2 text-xs text-muted-foreground break-words">{description}</span>}
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className="flex flex-row md:flex-col items-center md:items-stretch justify-between flex-1">
      <CardHeader className="flex-1 md:flex-none">
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <CardContent>
        <strong className={`text-2xl font-bold ${toneClasses[tone]}`}>
          {value ?? "—"}{" "}
        </strong>
        <span className="text-sm text-muted-foreground">{description}</span>
      </CardContent>
    </Card>
  );
};
