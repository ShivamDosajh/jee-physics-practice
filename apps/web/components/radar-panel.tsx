"use client";

import { PolarAngleAxis, PolarGrid, PolarRadiusAxis, Radar, RadarChart, ResponsiveContainer } from "recharts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { ReportCluster } from "@/lib/report";

/**
 * Spider chart over the 8 clusters (domain 0-100). The current series is filled; the previous
 * series (from test 2 on) is a dashed outline. Not-assessed axes plot at 0 with a label.
 */
export function RadarPanel({ clusters, title }: { clusters: ReportCluster[]; title: string }) {
  const hasPrevious = clusters.some((c) => c.previous !== null);
  const data = clusters.map((c) => ({
    axis:
      c.mastery === null ? `${c.name} (not assessed)` : c.low_confidence ? `${c.name} (low confidence)` : c.name,
    current: c.mastery === null ? 0 : Math.round(c.mastery),
    previous: c.previous === null ? 0 : Math.round(c.previous),
  }));
  return (
    <Card data-testid="radar">
      <CardHeader>
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="h-[340px] w-full sm:h-[400px]" role="img" aria-label={`${title}: ${data.map((d) => `${d.axis} ${d.current}`).join(", ")}`}>
          <ResponsiveContainer width="100%" height="100%">
            <RadarChart data={data} outerRadius="62%" margin={{ top: 10, right: 30, bottom: 10, left: 30 }}>
              <PolarGrid stroke="var(--border)" />
              <PolarAngleAxis dataKey="axis" tick={{ fontSize: 11, fill: "var(--muted-foreground)" }} />
              <PolarRadiusAxis domain={[0, 100]} tickCount={6} tick={{ fontSize: 10 }} axisLine={false} />
              {hasPrevious && (
                <Radar
                  name="Previous"
                  dataKey="previous"
                  stroke="var(--chart-2)"
                  strokeDasharray="5 4"
                  strokeWidth={2}
                  fill="none"
                  isAnimationActive={false}
                />
              )}
              <Radar
                name="Now"
                dataKey="current"
                stroke="var(--chart-1)"
                fill="var(--chart-1)"
                fillOpacity={0.3}
                strokeWidth={2}
                isAnimationActive={false}
              />
            </RadarChart>
          </ResponsiveContainer>
        </div>
        <div className="mt-2 flex gap-4 text-xs text-muted-foreground">
          <span className="flex items-center gap-1">
            <span className="inline-block h-2 w-4 rounded-sm bg-chart-1/60" /> Now
          </span>
          {hasPrevious && (
            <span className="flex items-center gap-1">
              <span className="inline-block w-4 border-t-2 border-dashed border-chart-2" /> Before this test
            </span>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
