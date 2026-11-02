import { describe, expect, it } from "vitest";
import { getGateDetail, getMilestoneDetail, getObjectiveDetail, getPersonDetail, getProjectDetail, getSearchIndex, listArchivedPeople, listArchivedWorkItems, listPeopleOptions, listWorkItemRefs } from "@/server/queries/details";
import { seedDatabase } from "@/server/seed/seed";
import { archivePerson } from "@/server/services/people";
import { archiveWorkItem } from "@/server/services/work-items";
import { createTestDatabase } from "./helpers";

const ANCHOR = "2026-11-02";

function seeded() {
  const test = createTestDatabase();
  return { ...test, ...seedDatabase(test.db, ANCHOR) };
}

describe("getObjectiveDetail", () => {
  it("lists every version, oldest first, with their reasons and criteria", () => {
    const { db, objectives } = seeded();
    const detail = getObjectiveDetail(db, objectives.dna as string);
    expect(detail?.versions.map((version) => version.versionNo)).toEqual([1, 2, 3]);
    expect(detail?.versions[0]?.reason).toBeNull();
    expect(detail?.versions[1]?.reason).toContain("unambitious");
    expect(detail?.versions[0]?.criteria[0]?.targetValue).toBe(40);
    expect(detail?.versions[2]?.criteria).toHaveLength(3);
  });

  it("brings in hypotheses with their status, linked gates and the projects it serves", () => {
    const { db, objectives } = seeded();
    const detail = getObjectiveDetail(db, objectives.dna as string);
    expect(detail?.hypotheses.map((row) => row.status).sort()).toEqual(["open", "refuted", "supported"]);
    expect(detail?.hypotheses[0]?.gates.map((row) => row.name)).toContain("Route selection");
    expect(detail?.projects.map((row) => row.name)).toEqual(["GC-rich assembly kit"]);
  });

  it("gathers evidence from the objective, its gates and its hypotheses, noting the version", () => {
    const { db, objectives } = seeded();
    const detail = getObjectiveDetail(db, objectives.dna as string);
    expect(detail?.evidence.map((row) => row.title).sort()).toEqual(["GC-rich panel, first round", "Second-operator replicate summary"]);
    expect(detail?.evidence.every((row) => row.versionNo === 1)).toBe(true);
  });

  it("reads gate decisions and other decisions together, with no copies", () => {
    const { db, projects } = seeded();
    const detail = getProjectDetail(db, projects.capping as string);
    expect(detail?.decisions.map((row) => row.kind).sort()).toEqual(["gate", "gate", "log"]);
    expect(detail?.decisions.filter((row) => row.isCorrected)).toHaveLength(1);
  });

  it("is null for an unknown id, or a project's id", () => {
    const { db, projects } = seeded();
    expect(getObjectiveDetail(db, "missing")).toBeNull();
    expect(getObjectiveDetail(db, projects.mrna as string)).toBeNull();
  });
});

describe("getProjectDetail", () => {
  it("keeps baseline, forecast and actual apart", () => {
    const { db, projects } = seeded();
    const detail = getProjectDetail(db, projects.lnp as string);
    expect(detail?.baselineEndDate).toBe("2027-02-20");
    expect(detail?.forecastEndDate).toBe("2027-03-17");
    expect(detail?.actualEndDate).toBeNull();
  });

  it("brings in milestones, gates, risks, team and dependencies", () => {
    const { db, projects } = seeded();
    const detail = getProjectDetail(db, projects.kit as string);
    expect(detail?.milestones.map((row) => row.name).sort()).toEqual(["Draft kit protocol", "First validated batch"]);
    expect(detail?.gates.map((row) => row.name)).toEqual(["Kit release review"]);
    expect(detail?.allocations.map((row) => row.personName).sort()).toEqual(["Anika Rao", "Chiara Conti"]);
    expect(detail?.dependencies.map((row) => row.blocker.name).sort()).toEqual(["10x runs complete", "12-week stability read-out"]);
    expect(detail?.objectives.map((row) => row.name)).toEqual(["Improve yield in difficult DNA constructs"]);
  });

  it("orders risks by score, highest first", () => {
    const { db, projects } = seeded();
    expect(getProjectDetail(db, projects.mrna as string)?.risks[0]?.description).toContain("LC-MS");
  });

  it("keeps real-plan allocations only", () => {
    const { db, projects } = seeded();
    expect(getProjectDetail(db, projects.kit as string)?.allocations).toHaveLength(2);
  });

  it("keeps history for a past allocation", () => {
    const { db, projects } = seeded();
    const ben = getProjectDetail(db, projects.mrna as string)?.allocations.filter((row) => row.personName === "Ben Hartley");
    expect(ben?.map((row) => row.mfte)).toEqual([600, 800]);
  });

  it("stays reachable once archived, with its gates and decisions", () => {
    const { db, ctx, projects } = seeded();
    archiveWorkItem(ctx, projects.capping as string, "Stopped");
    const detail = getProjectDetail(db, projects.capping as string);
    expect(detail?.ref.isArchived).toBe(true);
    expect(detail?.gates.map((row) => row.name)).toEqual(["Capping route feasibility"]);
    expect(detail?.gates[0]?.decisions).toHaveLength(2);
  });
});

describe("getMilestoneDetail", () => {
  it("shows its parent, gate, dependencies and re-baseline history", () => {
    const { db, projects } = seeded();
    const stability = getProjectDetail(db, projects.lnp as string)?.milestones.find((row) => row.name.startsWith("12-week"));
    const detail = getMilestoneDetail(db, stability?.id as string);
    expect(detail?.parent?.name).toBe("LNP formulation optimisation");
    expect(detail?.gates.map((row) => row.name)).toEqual(["Formulation go/no-go"]);
    expect(detail?.dependencies[0]?.blocked.name).toBe("Draft kit protocol");
    expect(detail?.rebaselines[0]).toMatchObject({ reason: expect.stringContaining("Scope added") });
  });

  it("is null for an unknown id", () => {
    expect(getMilestoneDetail(seeded().db, "missing")).toBeNull();
  });
});

describe("getGateDetail", () => {
  it("records which objective version a gate was set against, so moved goalposts show", () => {
    const { db, gates } = seeded();
    expect(getGateDetail(db, gates.routeGate as string, ANCHOR)).toMatchObject({ versionNo: 1, currentVersionNo: 3 });
  });

  it("has no version for a project's gate", () => {
    const { db, gates } = seeded();
    expect(getGateDetail(db, gates.leadGate as string, ANCHOR)).toMatchObject({ versionNo: null, currentVersionNo: null });
  });

  it("shows a post-hoc criterion, marked as such, with its reason", () => {
    const { db, gates } = seeded();
    const detail = getGateDetail(db, gates.routeGate as string, ANCHOR);
    expect(detail?.criteriaLockedAt).not.toBeNull();
    const postHoc = detail?.criteria.filter((row) => row.isPostHoc);
    expect(postHoc).toHaveLength(1);
    expect(postHoc?.[0]?.postHocReason).toContain("Single-operator");
  });

  it("shows decisions in order, and conditions with their state", () => {
    const { db, gates } = seeded();
    expect(getGateDetail(db, gates.routeGate as string, ANCHOR)?.decisions.map((row) => row.outcome)).toEqual(["defer", "go"]);
    expect(getGateDetail(db, gates.stageGate as string, ANCHOR)?.conditions.map((row) => row.status).sort()).toEqual(["met", "open"]);
  });

  it("names who decided", () => {
    const { db, gates } = seeded();
    expect(getGateDetail(db, gates.routeGate as string, ANCHOR)?.decisions[0]?.decidedBy).toBe("Michal");
  });

  it("counts allocations in force today, for the follow-up", () => {
    const { db, gates } = seeded();
    expect(getGateDetail(db, gates.cappingGate as string, ANCHOR)?.allocationsToday).toBe(2);
  });

  it("is null for an unknown id", () => {
    expect(getGateDetail(seeded().db, "missing", ANCHOR)).toBeNull();
  });
});

describe("getPersonDetail", () => {
  it("derives what someone works on from allocations", () => {
    const { db, people } = seeded();
    const detail = getPersonDetail(db, people.chiara as string);
    expect(detail?.skills).toEqual(["Capillary electrophoresis", "LC-MS"]);
    expect(detail?.allocations.map((row) => row.workItemName).sort()).toEqual(["GC-rich assembly kit", "Improve yield in difficult DNA constructs", "LNP formulation optimisation", "mRNA lead molecule"]);
  });

  it("shows leave and what they own", () => {
    const { db, people } = seeded();
    const daniel = getPersonDetail(db, people.daniel as string);
    expect(daniel?.unavailability.map((row) => row.kind)).toEqual(["leave"]);
    expect(daniel?.owned.map((row) => row.name)).toEqual(["LNP formulation optimisation"]);
  });

  it("is null for an unknown id", () => {
    expect(getPersonDetail(seeded().db, "missing")).toBeNull();
  });
});

describe("option lists and search", () => {
  it("offers only active people and items", () => {
    const { db, ctx, people, projects } = seeded();
    archivePerson(ctx, people.farid as string, "Left");
    archiveWorkItem(ctx, projects.capping as string, "Stopped");
    expect(listPeopleOptions(db).map((row) => row.name)).not.toContain("Farid Nasser");
    expect(listWorkItemRefs(db, "project").map((row) => row.name)).not.toContain("Enzymatic capping route");
    expect(listWorkItemRefs(db).length).toBe(6);
    expect(listArchivedWorkItems(db, "project").map((row) => row.name)).toEqual(["Enzymatic capping route"]);
    expect(listArchivedWorkItems(db, "objective")).toEqual([]);
    expect(listArchivedPeople(db).map((row) => row.name)).toEqual(["Farid Nasser"]);
  });

  it("searches everything, marking what's archived, so history stays reachable", () => {
    const { db, ctx, projects } = seeded();
    archiveWorkItem(ctx, projects.capping as string, "Stopped");
    const index = getSearchIndex(db);
    expect(index.find((row) => row.name === "Enzymatic capping route")).toMatchObject({ type: "Project", isArchived: true, href: `/projects/${projects.capping}` });
    expect(new Set(index.map((row) => row.type))).toEqual(new Set(["Objective", "Project", "Milestone", "Gate", "Person"]));
    expect(index.find((row) => row.name === "Route selection")?.href).toMatch(/^\/gates\//);
  });
});
