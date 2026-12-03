"use client";

import { PolarAngleAxis, PolarGrid, PolarRadiusAxis, Radar, RadarChart, ResponsiveContainer } from "recharts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { ReportCluster } from "@/lib/report";

/**
 * Spider chart over the 8 clusters (domain 0-100). The current series is filled; the previous
 * series (from test 2 on) is a dashed outline. Not-assessed axes plot at 0 with a label.
 */
/** Splits an axis label into lines of at most ~14 characters. */
function wrap(label: string, max = 14): string[] {
  const lines: string[] = [];
  let cur = "";
  for (const word of label.split(" ")) {
    if (cur && (cur + " " + word).length > max) {
      lines.push(cur);
      cur = word;
    } else {
      cur = cur ? `${cur} ${word}` : word;
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

type TickProps = { x?: number | string; y?: number | string; textAnchor?: string; payload?: { value: string } };

function AxisTick({ x = 0, y = 0, textAnchor = "middle", payload }: TickProps) {
  const [name, note] = (payload?.value ?? "").split("|");
  const lines = wrap(name);
  const all = note ? [...lines, note] : lines;
  const cy = Number(y);
  const dy0 = cy < 150 ? -(all.length - 1) * 12 : 0;
  return (
    <text x={x} y={cy} textAnchor={textAnchor as "start" | "middle" | "end"} fontSize={11} fill="var(--muted-foreground)">
      {all.map((line, i) => (
        <tspan key={i} x={x} dy={i === 0 ? dy0 : 12} fontStyle={note && i === all.length - 1 ? "italic" : undefined}>
          {line}
        </tspan>
      ))}
    </text>
  );
}

export function RadarPanel({ clusters, title }: { clusters: ReportCluster[]; title: string }) {
  const hasPrevious = clusters.some((c) => c.previous !== null);
  const data = clusters.map((c) => ({
    // "name|note": AxisTick puts the note on its own line.
    axis: c.mastery === null ? `${c.name}|(not assessed)` : c.low_confidence ? `${c.name}|(low confidence)` : c.name,
    current: c.mastery === null ? 0 : Math.round(c.mastery),
    previous: c.previous === null ? 0 : Math.round(c.previous),
  }));
  return (
    <Card data-testid="radar">
      <CardHeader>
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="h-[320px] w-full sm:h-[400px] [&_svg]:overflow-visible" role="img" aria-label={`${title}: ${data.map((d) => `${d.axis.replace("|", " ")} ${d.current}`).join(", ")}`}>
          <ResponsiveContainer width="100%" height="100%">
            <RadarChart data={data} outerRadius="48%" margin={{ top: 24, right: 0, bottom: 24, left: 0 }}>
              <PolarGrid stroke="var(--border)" />
              <PolarAngleAxis dataKey="axis" tick={(props: TickProps) => <AxisTick {...props} />} />
              <PolarRadiusAxis angle={67.5} domain={[0, 100]} tickCount={6} tick={{ fontSize: 10 }} axisLine={false} />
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
