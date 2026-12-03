import syllabus from "../../../content/syllabus.json";

export type Unit = (typeof syllabus.units)[number];
export type Cluster = (typeof syllabus.clusters)[number];

export const UNITS: Unit[] = syllabus.units;
export const CLUSTERS: Cluster[] = syllabus.clusters;
export const unitById = new Map(UNITS.map((u) => [u.id, u]));
export const clusterById = new Map(CLUSTERS.map((c) => [c.id, c]));

export function unitName(id: string): string {
  return unitById.get(id)?.name ?? id;
}
