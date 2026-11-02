import { describe, expect, it } from "vitest";
import type { PersonFacts, ObjectiveFacts, ProjectFacts } from "./portfolio";
import { findSinglePointsOfFailure } from "./single-point-of-failure";

const WINDOW = { start: "2026-11-02", end: "2026-11-13" };

function project(id: string, overrides: Partial<ProjectFacts> = {}): ProjectFacts {
  return {
    kind: "project",
    id,
    name: id,
    ownerId: null,
    priority: "high",
    strategicImportance: "high",
    isCritical: true,
    createdAt: "2026-01-01T09:00:00.000Z",
    lastUpdatedAt: null,
    status: "active",
    baselineStartDate: null,
    baselineEndDate: null,
    forecastStartDate: null,
    forecastEndDate: null,
    actualStartDate: null,
    actualEndDate: null,
    ...overrides,
  };
}

function objective(id: string, overrides: Partial<ObjectiveFacts> = {}): ObjectiveFacts {
  return { kind: "objective", id, name: id, ownerId: null, priority: "high", strategicImportance: "high", isCritical: true, createdAt: "2026-01-01T09:00:00.000Z", lastUpdatedAt: null, status: "active", targetDate: null, reviewDate: null, ...overrides };
}

function person(id: string): PersonFacts {
  return { id, name: id, role: "", capacityMfte: 1000 };
}

function allocation(personId: string, workItemId: string, overrides: { start?: string; end?: string | null } = {}) {
  return { personId, workItemId, start: overrides.start ?? "2026-01-01", end: overrides.end ?? null, mfte: 500 };
}

function required(workItemId: string, skillId = "lcms") {
  return { workItemId, skillId, skillName: skillId.toUpperCase() };
}

function inputs(overrides: Partial<Parameters<typeof findSinglePointsOfFailure>[0]> = {}): Parameters<typeof findSinglePointsOfFailure>[0] {
  return { workItems: [], people: [], allocations: [], personSkills: [], requiredSkills: [], projectObjectiveLinks: [], ...overrides };
}

describe("skills", () => {
  it("flags a skill critical work needs and only one person holds", () => {
    const result = findSinglePointsOfFailure(inputs({ workItems: [project("p")], people: [person("a")], personSkills: [{ personId: "a", skillId: "lcms" }], requiredSkills: [required("p")] }), WINDOW);
    expect(result.skills).toEqual([{ skillId: "lcms", skillName: "LCMS", holder: { id: "a", name: "a" }, workItems: [{ id: "p", name: "p", kind: "project" }] }]);
  });

  it("names every item affected, in one row", () => {
    const result = findSinglePointsOfFailure(
      inputs({ workItems: [project("q"), project("p")], people: [person("a")], personSkills: [{ personId: "a", skillId: "lcms" }], requiredSkills: [required("q"), required("p"), required("p")] }),
      WINDOW,
    );
    expect(result.skills).toHaveLength(1);
    expect(result.skills[0]?.workItems.map((item) => item.id)).toEqual(["p", "q"]);
  });

  it("doesn't flag a skill two people hold", () => {
    const result = findSinglePointsOfFailure(
      inputs({
        workItems: [project("p")],
        people: [person("a"), person("b")],
        personSkills: [
          { personId: "a", skillId: "lcms" },
          { personId: "b", skillId: "lcms" },
        ],
        requiredSkills: [required("p")],
      }),
      WINDOW,
    );
    expect(result.skills).toEqual([]);
  });

  it("flags a skill nobody holds, ahead of those somebody does", () => {
    const result = findSinglePointsOfFailure(
      inputs({ workItems: [project("p")], people: [person("a")], personSkills: [{ personId: "a", skillId: "held" }], requiredSkills: [required("p", "held"), required("p", "nobody")] }),
      WINDOW,
    );
    expect(result.skills.map((row) => [row.skillId, row.holder?.id ?? null])).toEqual([
      ["nobody", null],
      ["held", "a"],
    ]);
  });

  it("doesn't count an archived person as holding it", () => {
    const result = findSinglePointsOfFailure(
      inputs({
        workItems: [project("p")],
        people: [person("a")],
        personSkills: [
          { personId: "a", skillId: "lcms" },
          { personId: "left", skillId: "lcms" },
        ],
        requiredSkills: [required("p")],
      }),
      WINDOW,
    );
    expect(result.skills[0]?.holder?.id).toBe("a");
  });

  it("ignores work that isn't critical or isn't current", () => {
    const result = findSinglePointsOfFailure(
      inputs({
        workItems: [project("ordinary", { isCritical: false }), project("done", { status: "completed" })],
        people: [person("a")],
        personSkills: [{ personId: "a", skillId: "lcms" }],
        requiredSkills: [required("ordinary"), required("done")],
      }),
      WINDOW,
    );
    expect(result.skills).toEqual([]);
  });

  it("puts the skill affecting the most work first", () => {
    const result = findSinglePointsOfFailure(
      inputs({
        workItems: [project("p"), project("q")],
        people: [person("a")],
        personSkills: [
          { personId: "a", skillId: "one" },
          { personId: "a", skillId: "two" },
        ],
        requiredSkills: [required("p", "one"), required("p", "two"), required("q", "two")],
      }),
      WINDOW,
    );
    expect(result.skills.map((row) => row.skillId)).toEqual(["two", "one"]);
  });
});

describe("people", () => {
  it("flags critical work with exactly one person on it", () => {
    const result = findSinglePointsOfFailure(inputs({ workItems: [project("p")], people: [person("a")], allocations: [allocation("a", "p")] }), WINDOW);
    expect(result.people).toEqual([{ person: { id: "a", name: "a" }, workItem: { id: "p", name: "p", kind: "project" } }]);
  });

  it("doesn't flag two people", () => {
    const result = findSinglePointsOfFailure(inputs({ workItems: [project("p")], people: [person("a"), person("b")], allocations: [allocation("a", "p"), allocation("b", "p")] }), WINDOW);
    expect(result.people).toEqual([]);
  });

  it("counts one person once, across consecutive records", () => {
    const rows = [allocation("a", "p", { end: "2026-11-05" }), allocation("a", "p", { start: "2026-11-06" })];
    expect(findSinglePointsOfFailure(inputs({ workItems: [project("p")], people: [person("a")], allocations: rows }), WINDOW).people).toHaveLength(1);
  });

  it("doesn't flag nobody, which under-resourcing covers", () => {
    expect(findSinglePointsOfFailure(inputs({ workItems: [project("p")] }), WINDOW).people).toEqual([]);
  });

  it("ignores an allocation that's over, an archived person, and non-critical work", () => {
    const ended = inputs({ workItems: [project("p")], people: [person("a"), person("b")], allocations: [allocation("a", "p"), allocation("b", "p", { end: "2026-10-31" })] });
    expect(findSinglePointsOfFailure(ended, WINDOW).people.map((row) => row.person.id)).toEqual(["a"]);
    const archived = inputs({ workItems: [project("p")], people: [person("a")], allocations: [allocation("a", "p"), allocation("left", "p")] });
    expect(findSinglePointsOfFailure(archived, WINDOW).people.map((row) => row.person.id)).toEqual(["a"]);
    const ordinary = inputs({ workItems: [project("p", { isCritical: false })], people: [person("a")], allocations: [allocation("a", "p")] });
    expect(findSinglePointsOfFailure(ordinary, WINDOW).people).toEqual([]);
  });

  it("counts an objective's linked project team, so it isn't flagged while they're on it", () => {
    const base = {
      workItems: [objective("o"), project("p", { isCritical: false })],
      people: [person("lead"), person("a")],
      projectObjectiveLinks: [{ projectId: "p", objectiveId: "o" }],
    };
    expect(findSinglePointsOfFailure(inputs({ ...base, allocations: [allocation("lead", "o"), allocation("a", "p")] }), WINDOW).people).toEqual([]);
    expect(findSinglePointsOfFailure(inputs({ ...base, allocations: [allocation("lead", "o")] }), WINDOW).people.map((row) => row.workItem.id)).toEqual(["o"]);
  });

  it("flags an objective whose only person works through a linked project", () => {
    const result = findSinglePointsOfFailure(
      inputs({
        workItems: [objective("o"), project("p", { isCritical: false })],
        people: [person("a")],
        projectObjectiveLinks: [{ projectId: "p", objectiveId: "o" }],
        allocations: [allocation("a", "p")],
      }),
      WINDOW,
    );
    expect(result.people.map((row) => row.workItem.id)).toEqual(["o"]);
  });

  it("doesn't count a finished linked project's team", () => {
    const result = findSinglePointsOfFailure(
      inputs({
        workItems: [objective("o"), project("p", { status: "completed", isCritical: false })],
        people: [person("lead"), person("a")],
        projectObjectiveLinks: [{ projectId: "p", objectiveId: "o" }],
        allocations: [allocation("lead", "o"), allocation("a", "p")],
      }),
      WINDOW,
    );
    expect(result.people.map((row) => row.person.id)).toEqual(["lead"]);
  });
});
