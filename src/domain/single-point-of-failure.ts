import { isCurrentWork, type PortfolioSnapshot, type WorkItemFacts } from "./portfolio";
import { averageMfte, type ClosedWindow } from "./utilisation";

export interface SkillGap {
  skillId: string;
  skillName: string;
  /** Who holds the skill. Null means nobody does, which is worse. */
  holder: { id: string; name: string } | null;
  workItems: Pick<WorkItemFacts, "id" | "name" | "kind">[];
}

export interface SolePerson {
  person: { id: string; name: string };
  workItem: Pick<WorkItemFacts, "id" | "name" | "kind">;
}

export interface SinglePointsOfFailure {
  skills: SkillGap[];
  people: SolePerson[];
}

type Inputs = Pick<PortfolioSnapshot, "workItems" | "people" | "allocations" | "personSkills" | "requiredSkills" | "projectObjectiveLinks">;

/**
 * Critical work that depends on one person, in the brief's two forms: a skill only one person holds, and work with
 * only one person on it. An objective served through projects counts the people on those projects, because they're
 * doing the work (plan decision 4).
 */
export function findSinglePointsOfFailure(snapshot: Inputs, window: ClosedWindow): SinglePointsOfFailure {
  const criticalWork = snapshot.workItems.filter((item) => item.isCritical && isCurrentWork(item));
  const activeIds = new Set(snapshot.people.map((person) => person.id));

  const bySkill = new Map<string, { skillName: string; items: Map<string, WorkItemFacts> }>();
  for (const required of snapshot.requiredSkills) {
    const item = criticalWork.find((candidate) => candidate.id === required.workItemId);
    if (!item) continue;
    const entry = bySkill.get(required.skillId) ?? { skillName: required.skillName, items: new Map() };
    entry.items.set(item.id, item);
    bySkill.set(required.skillId, entry);
  }

  const skills: SkillGap[] = [];
  for (const [skillId, entry] of bySkill) {
    const holders = snapshot.personSkills.filter((row) => row.skillId === skillId && activeIds.has(row.personId));
    if (holders.length > 1) continue;
    const holderId = holders[0]?.personId;
    const holder = snapshot.people.find((person) => person.id === holderId);
    skills.push({
      skillId,
      skillName: entry.skillName,
      holder: holder ? { id: holder.id, name: holder.name } : null,
      workItems: [...entry.items.values()].map(({ id, name, kind }) => ({ id, name, kind })).sort((a, b) => a.name.localeCompare(b.name)),
    });
  }
  skills.sort((a, b) => Number(a.holder !== null) - Number(b.holder !== null) || b.workItems.length - a.workItems.length || a.skillName.localeCompare(b.skillName));

  const peopleOn = (workItemId: string): string[] =>
    snapshot.allocations.filter((allocation) => allocation.workItemId === workItemId && activeIds.has(allocation.personId) && averageMfte([allocation], window) > 0).map((allocation) => allocation.personId);

  const people: SolePerson[] = criticalWork.flatMap((item) => {
    const onThisItem = peopleOn(item.id);
    const viaProjects =
      item.kind === "objective"
        ? snapshot.projectObjectiveLinks
            .filter((link) => link.objectiveId === item.id)
            .filter((link) => snapshot.workItems.some((candidate) => candidate.id === link.projectId && isCurrentWork(candidate)))
            .flatMap((link) => peopleOn(link.projectId))
        : [];
    const everyone = new Set([...onThisItem, ...viaProjects]);
    if (everyone.size !== 1) return [];
    const person = snapshot.people.find((candidate) => everyone.has(candidate.id));
    if (!person) return [];
    return [{ person: { id: person.id, name: person.name }, workItem: { id: item.id, name: item.name, kind: item.kind } }];
  });

  return { skills, people };
}
