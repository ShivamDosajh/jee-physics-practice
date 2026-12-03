import type { Report } from "@/lib/report";

export function ReportView({ report }: { report: Report; nextSet: { id: string; status: string; started: boolean } | null }) {
  return <h1 className="text-2xl font-bold">Test {report.set_seq} report</h1>;
}
