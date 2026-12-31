import { asc, eq, isNull } from "drizzle-orm";
import type { EvidenceFacts, EvidenceSupport } from "@/domain/evidence";
import type { EvidenceKind } from "@/domain/vocabulary";
import type { Db } from "@/server/db/client";
import { formRevision } from "@/server/revision";
import { evidence, evidenceLink, gate, hypothesis, milestone, objectiveVersion, workItem } from "@/server/db/schema";

export interface EvidenceRecord extends EvidenceFacts {
  id: string;
  /** Sent back by the form that corrects it, to notice a change made in between. */
  revision: string;
  /** The objective version current when recorded, to show if the goalposts have since moved. */
  versionNo: number | null;
  supports: (EvidenceSupport & { objectiveId?: string })[];
}

/** Every record, archived ones included, with everything each one supports. */
export function listEvidence(db: Db): EvidenceRecord[] {
  const links = db.select().from(evidenceLink).all();
  const workItems = new Map(db.select().from(workItem).all().map((row) => [row.id, row]));
  const gates = new Map(db.select().from(gate).all().map((row) => [row.id, row]));
  const milestones = new Map(db.select().from(milestone).all().map((row) => [row.id, row]));
  const hypotheses = new Map(db.select().from(hypothesis).all().map((row) => [row.id, row]));

  const supportOf = (link: typeof evidenceLink.$inferSelect): EvidenceRecord["supports"][number] | null => {
    if (link.workItemId !== null) {
      const item = workItems.get(link.workItemId);
      return item ? { type: item.kind === "objective" ? "objective" : "project", id: item.id, name: item.name } : null;
    }
    if (link.gateId !== null) {
      const row = gates.get(link.gateId);
      return row ? { type: "gate", id: row.id, name: row.name } : null;
    }
    if (link.milestoneId !== null) {
      const row = milestones.get(link.milestoneId);
      return row ? { type: "milestone", id: row.id, name: row.name } : null;
    }
    const row = link.hypothesisId === null ? undefined : hypotheses.get(link.hypothesisId);
    return row ? { type: "hypothesis", id: row.id, name: row.statement, objectiveId: row.objectiveId } : null;
  };

  return db
    .select({ row: evidence, versionNo: objectiveVersion.versionNo })
    .from(evidence)
    .leftJoin(objectiveVersion, eq(objectiveVersion.id, evidence.objectiveVersionId))
    .all()
    .map(({ row, versionNo }) => ({
      id: row.id,
      revision: formRevision(db, "evidence", row.id),
      kind: row.kind as EvidenceKind,
      title: row.title,
      uri: row.uri,
      summary: row.summary,
      recordedOn: row.recordedOn,
      isArchived: row.archivedAt !== null,
      versionNo,
      supports: links.filter((link) => link.evidenceId === row.id).flatMap((link) => supportOf(link) ?? []),
    }));
}

/** Everything evidence can be linked to, as "column:id" values. Archived things don't need new evidence. */
export function listEvidenceTargets(db: Db): { value: string; label: string }[] {
  const items = db.select().from(workItem).where(isNull(workItem.archivedAt)).orderBy(asc(workItem.kind), asc(workItem.name)).all();
  const nameOf = new Map(items.map((item) => [item.id, item.name]));
  const under = <T extends { workItemId: string }>(rows: readonly T[]) => rows.filter((row) => nameOf.has(row.workItemId));
  return [
    ...items.map((item) => ({ value: `workItemId:${item.id}`, label: `${item.kind === "objective" ? "Objective" : "Project"}: ${item.name}` })),
    ...under(db.select().from(gate).where(isNull(gate.archivedAt)).orderBy(asc(gate.name)).all()).map((row) => ({ value: `gateId:${row.id}`, label: `Gate: ${row.name} (${nameOf.get(row.workItemId)})` })),
    ...under(db.select().from(milestone).where(isNull(milestone.archivedAt)).orderBy(asc(milestone.name)).all()).map((row) => ({ value: `milestoneId:${row.id}`, label: `Milestone: ${row.name} (${nameOf.get(row.workItemId)})` })),
    ...db
      .select()
      .from(hypothesis)
      .where(isNull(hypothesis.archivedAt))
      .orderBy(asc(hypothesis.statement))
      .all()
      .filter((row) => nameOf.has(row.objectiveId))
      .map((row) => ({ value: `hypothesisId:${row.id}`, label: `Approach: ${row.statement}` })),
  ];
}
