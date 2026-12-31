// Realistic demo portfolio (brief, Phase 0). It goes through the real services, so seeding exercises the same
// rules and change log as the app. All dates are relative to the anchor so the data never goes stale,
// and a fixed anchor gives identical output, ids included.
import { addDays, addMonths, startOfMonth } from "@/domain/calendar-date";
import type { AppDatabase } from "@/server/db/client";
import { recordActual } from "@/server/services/actuals";
import type { ServiceContext } from "@/server/services/context";
import { createCostLine, setBudget, setCostRate } from "@/server/services/finance";
import {
  addGateCriterion,
  createGate,
  lockGateCriteria,
  moveGate,
  recordGateDecision,
  resolveGateCondition,
} from "@/server/services/gates";
import {
  completeMilestone,
  createMilestone,
  moveMilestoneForecast,
  rebaselineMilestone,
  setMilestoneStatus,
} from "@/server/services/milestones";
import { addUnavailability, createPerson } from "@/server/services/people";
import { addEvidence, archiveEvidence, createDependency, createRisk, recordDecision } from "@/server/services/register";
import { createAllocation, createRequirement, createScenario, endAllocation, setAllocationPeriod, setRequirementPeriod } from "@/server/services/resources";
import { discardScenario } from "@/server/services/scenarios";
import { takeSnapshot } from "@/server/services/trends";
import {
  createHypothesis,
  createObjective,
  createProject,
  moveProjectForecastEnd,
  recordMeasurement,
  recordProgressSignal,
  reviseObjective,
  setHypothesisStatus,
  setWorkItemStatus,
} from "@/server/services/work-items";

export interface SeedSummary {
  anchor: string;
  people: Record<string, string>;
  objectives: Record<string, string>;
  projects: Record<string, string>;
  gates: Record<string, string>;
}

/** A clock that history is replayed through, ticking 1ms per read so timestamps keep their order. */
function createSeedContext(db: AppDatabase, anchor: string) {
  let date = addDays(anchor, -200);
  let tick = 0;
  let idCounter = 0;
  const ctx: ServiceContext = {
    db,
    now: () => {
      tick += 1;
      const seconds = String(Math.floor(tick / 1000) % 60).padStart(2, "0");
      const millis = String(tick % 1000).padStart(3, "0");
      return `${date}T09:00:${seconds}.${millis}Z`;
    },
    newId: () => {
      idCounter += 1;
      return `00000000-0000-4000-8000-${String(idCounter).padStart(12, "0")}`;
    },
    origin: "person",
  };
  const on = (offset: number) => {
    date = addDays(anchor, offset);
    tick = 0;
    return date;
  };
  return { ctx, on, day: (offset: number) => addDays(anchor, offset) };
}

export function seedDatabase(db: AppDatabase, anchor: string): SeedSummary {
  const { ctx, on, day } = createSeedContext(db, anchor);

  return db.transaction((tx) => {
    const c: ServiceContext = { ...ctx, db: tx };
    /** What an AI would do through the MCP extension, so the demo shows how its changes are marked. */
    const byAi: ServiceContext = { ...c, origin: "ai" };

    // ---- People: different skills, different leave -------------------------------------------
    on(-200);
    const lead = createPerson(c, { name: "Michal", role: "R&D Lead", capacityMfte: 200, skills: ["Portfolio management"], notes: "Most time goes to leadership, outside this plan." });
    const anika = createPerson(c, { name: "Anika Rao", role: "Senior Scientist, Molecular Biology", capacityMfte: 1000, skills: ["Construct design", "Cloning"] });
    const ben = createPerson(c, { name: "Ben Hartley", role: "Principal Scientist, Process Development", capacityMfte: 1000, skills: ["In vitro transcription", "Purification"] });
    const chiara = createPerson(c, { name: "Chiara Conti", role: "Scientist, Analytics", capacityMfte: 1000, skills: ["LC-MS", "Capillary electrophoresis"], notes: "The only person qualified on the LC-MS method." });
    const daniel = createPerson(c, { name: "Daniel Osei", role: "Scientist, Formulation", capacityMfte: 1000, skills: ["LNP formulation", "Design of experiments"] });
    const elena = createPerson(c, { name: "Elena Petrova", role: "Senior Scientist, Computational Biology", capacityMfte: 800, skills: ["Bioinformatics", "Construct design"], notes: "Works four days a week." });
    const farid = createPerson(c, { name: "Farid Nasser", role: "Scientist, Cell Biology", capacityMfte: 1000, skills: ["Cell assays", "Transfection"] });

    addUnavailability(c, { personId: daniel, kind: "leave", startDate: day(10), endDate: day(30), note: "Annual leave" });
    addUnavailability(c, { personId: anika, kind: "conference", startDate: day(16), endDate: day(19), note: "Synthetic biology conference" });
    addUnavailability(c, { personId: farid, kind: "leave", startDate: day(-20), endDate: day(-13), note: "Annual leave" });
    addUnavailability(c, { personId: ben, kind: "working_pattern", startDate: day(40), endDate: null, capacityLostPermille: 200, note: "Moves to a four-day week" });

    // ---- Objective evolved through versions ----------------------------------------------------
    on(-190);
    const dna = createObjective(c, {
      name: "Improve yield in difficult DNA constructs",
      ownerId: anika,
      priority: "high",
      strategicImportance: "high",
      isCritical: true,
      description: "GC-rich and repeat-heavy constructs routinely fail or give poor full-length yield.",
      rationale: "Construct failures add weeks to every programme that relies on them.",
      targetOutcome: "Reliable full-length yield on our hardest construct class.",
      targetDate: day(120),
      reviewDate: day(25),
      requiredSkills: ["Construct design"],
      criteria: [
        { metric: "Full-length yield on GC-rich panel", unit: "%", baselineValue: 18, targetValue: 40 },
        { metric: "Sequence fidelity", unit: "%", baselineValue: 99.2, targetValue: 99.5 },
      ],
    });
    const [yieldCriterion, fidelityCriterion] = dna.criterionIds as [string, string];
    recordMeasurement(c, { objectiveId: dna.id, criterionId: yieldCriterion, value: 18, measuredOn: day(-190), note: "Starting panel" });
    recordProgressSignal(c, { kind: "objective", workItemId: dna.id, rating: "low", note: "No route has beaten the baseline yet", signalOn: day(-190) });

    const polymerase = createHypothesis(c, { objectiveId: dna.id, statement: "An engineered high-processivity polymerase gets through GC-rich regions" });
    const additive = createHypothesis(c, { objectiveId: dna.id, statement: "Betaine and DMSO additives alone are enough to rescue yield" });
    const assembly = createHypothesis(c, { objectiveId: dna.id, statement: "Split-and-assemble avoids the problem regions altogether" });

    const routeGate = createGate(c, {
      workItemId: dna.id,
      name: "Route selection",
      decisionOwnerId: lead,
      baselineDate: day(-80),
      scientificQuestion: "Which route should carry the objective forward?",
      originalHypothesis: "At least one route exceeds 30% yield on the GC-rich panel.",
      evidenceRequired: "Head-to-head panel data with replicate runs.",
      keyUncertainties: "Whether panel results hold at larger scale.",
      ownerRecommendation: "Continue with the polymerase route.",
      criteria: ["Yield of at least 30% on the GC-rich panel", "Fidelity no worse than the current process"],
      hypothesisIds: [polymerase, additive, assembly],
    });

    on(-120);
    recordMeasurement(c, { objectiveId: dna.id, criterionId: yieldCriterion, value: 24, measuredOn: day(-120) });
    addEvidence(c, {
      kind: "link",
      title: "GC-rich panel, first round",
      uri: "https://intranet.example/reports/gc-panel-1",
      summary: "Polymerase variant gave 24%; additives gave no significant change.",
      recordedOn: day(-120),
      targets: [{ gateId: routeGate }, { hypothesisId: polymerase }],
    });

    on(-100);
    addGateCriterion(c, {
      gateId: routeGate,
      description: "Result must be reproduced by a second operator",
      postHocReason: "Single-operator runs were found to vary more than expected.",
    });

    on(-80);
    recordGateDecision(c, {
      gateId: routeGate,
      outcome: "defer",
      rationale: "Promising, but only one replicate set exists and it sits below the threshold.",
      nextReviewDate: day(-45),
      decidedById: lead,
      decidedOn: day(-80),
    });
    setHypothesisStatus(c, additive, "refuted", "No significant yield change across the panel.");
    recordProgressSignal(c, { kind: "objective", workItemId: dna.id, rating: "medium", note: "Polymerase route is promising but unconfirmed", signalOn: day(-80) });

    on(-60);
    recordMeasurement(c, { objectiveId: dna.id, criterionId: yieldCriterion, value: 34, measuredOn: day(-60), note: "Second operator" });
    recordMeasurement(c, { objectiveId: dna.id, criterionId: fidelityCriterion, value: 99.4, measuredOn: day(-60) });
    addEvidence(c, {
      kind: "summary",
      title: "Second-operator replicate summary",
      summary: "Second operator reached 34%. Fidelity unchanged within error.",
      recordedOn: day(-60),
      targets: [{ gateId: routeGate }, { workItemId: dna.id }],
    });

    on(-45);
    recordGateDecision(c, {
      gateId: routeGate,
      outcome: "go",
      rationale: "Replicated above threshold, with fidelity maintained.",
      resourcesAuthorised: "Up to 1.5 FTE for the next stage.",
      decidedById: lead,
      decidedOn: day(-45),
    });
    setHypothesisStatus(c, polymerase, "supported", "Replicated at 34% by a second operator.");

    on(-40);
    const dnaV2 = reviseObjective(
      c,
      dna.id,
      {
        description: "GC-rich and repeat-heavy constructs routinely fail or give poor full-length yield.",
        rationale: "Construct failures add weeks to every programme that relies on them.",
        targetOutcome: "Commercially useful full-length yield on our hardest construct class.",
        criteria: [
          { criterionId: yieldCriterion, metric: "Full-length yield on GC-rich panel", unit: "%", baselineValue: 18, targetValue: 60 },
          { criterionId: fidelityCriterion, metric: "Sequence fidelity", unit: "%", baselineValue: 99.2, targetValue: 99.5 },
        ],
      },
      "The polymerase route made the original 40% target look unambitious.",
    );
    on(-15);
    reviseObjective(
      c,
      dna.id,
      {
        description: "GC-rich and repeat-heavy constructs routinely fail or give poor full-length yield.",
        rationale: "Construct failures add weeks to every programme, and the kit project now depends on this work.",
        targetOutcome: "Commercially useful full-length yield on our hardest construct class, at kit scale.",
        criteria: [
          { criterionId: dnaV2.criterionIds[0], metric: "Full-length yield on GC-rich panel", unit: "%", baselineValue: 18, targetValue: 60 },
          { criterionId: dnaV2.criterionIds[1], metric: "Sequence fidelity", unit: "%", baselineValue: 99.2, targetValue: 99.5 },
          { metric: "Reagent cost per reaction", unit: "EUR", baselineValue: 14, targetValue: 8 },
        ],
      },
      "Added cost once the kit project made it relevant.",
    );
    on(-12);
    recordMeasurement(c, { objectiveId: dna.id, criterionId: yieldCriterion, value: 41.5, measuredOn: day(-12) });
    recordProgressSignal(c, { kind: "objective", workItemId: dna.id, rating: "medium", note: "On trend, though the new 60% target is a stretch", signalOn: day(-12) });

    const scaleUpGate = createGate(c, {
      workItemId: dna.id,
      name: "Scale-up readiness",
      decisionOwnerId: lead,
      baselineDate: day(12),
      scientificQuestion: "Does the polymerase route hold at 10x scale?",
      originalHypothesis: "Yield drops by no more than 15% at 10x scale.",
      evidenceRequired: "Three 10x runs, including one on the hardest construct.",
      keyUncertainties: "Enzyme supply at scale.",
      criteria: ["Yield loss at 10x scale no more than 15%", "Three successful consecutive runs"],
      hypothesisIds: [polymerase],
    });
    const panelMilestone = createMilestone(c, { workItemId: dna.id, name: "10x runs complete", ownerId: anika, baselineDate: day(8), status: "in_progress", isCritical: true });

    // ---- Objective with no project: stale on purpose --------------------------------------------
    on(-150);
    const stability = createObjective(c, {
      name: "Predict mRNA stability from sequence",
      ownerId: elena,
      priority: "medium",
      strategicImportance: "medium",
      isCritical: true,
      description: "An exploratory model to rank candidates before any wet-lab work.",
      rationale: "Earlier triage would save bench time across the portfolio.",
      targetOutcome: "A model that the team trusts enough to use for triage.",
      reviewDate: day(45),
      criteria: [{ metric: "Team uses the model routinely for triage" }],
    });
    createHypothesis(c, { objectiveId: stability.id, statement: "Published degradation data is enough to train a useful ranking model" });
    on(-50);
    recordProgressSignal(c, { kind: "objective", workItemId: stability.id, rating: "low", note: "Early results are noisy; more training data needed", signalOn: day(-50) });

    // ---- Objective served by two projects --------------------------------------------------------
    on(-180);
    const platform = createObjective(c, {
      name: "Deliver a clinical-grade mRNA candidate",
      ownerId: ben,
      priority: "critical",
      strategicImportance: "high",
      isCritical: true,
      description: "A lead mRNA molecule and a formulation that can move into preclinical work.",
      rationale: "The main strategic commitment for the next two years.",
      targetOutcome: "A lead candidate, formulated, meeting preclinical entry criteria.",
      targetDate: day(240),
      reviewDate: day(40),
      criteria: [
        { metric: "Protein expression versus benchmark", unit: "x", baselineValue: 1, targetValue: 3 },
        { metric: "dsRNA impurity", unit: "%", baselineValue: 2, targetValue: 0.5 },
      ],
    });
    on(-20);
    recordMeasurement(c, { objectiveId: platform.id, criterionId: platform.criterionIds[0] as string, value: 2.2, measuredOn: day(-20) });
    recordMeasurement(c, { objectiveId: platform.id, criterionId: platform.criterionIds[1] as string, value: 0.9, measuredOn: day(-20) });
    on(-8);
    recordProgressSignal(c, { kind: "objective", workItemId: platform.id, rating: "high", note: "Both measures are moving towards target", signalOn: day(-8) });

    // ---- Project: healthy ---------------------------------------------------------------------------
    on(-170);
    const mrna = createProject(c, {
      name: "mRNA lead molecule",
      ownerId: ben,
      priority: "critical",
      strategicImportance: "high",
      isCritical: true,
      description: "Develop and select the lead mRNA molecule.",
      deliverables: "Lead sequence, process description, analytical package.",
      baselineStartDate: day(-170),
      baselineEndDate: day(150),
      actualStartDate: day(-168),
      objectiveIds: [platform.id],
      requiredSkills: ["LC-MS", "In vitro transcription"],
    });
    const sequenceDone = createMilestone(c, { workItemId: mrna, name: "Sequence shortlist agreed", ownerId: elena, baselineDate: day(-90), isCritical: true });
    const processDone = createMilestone(c, { workItemId: mrna, name: "IVT process locked", ownerId: ben, baselineDate: day(-25), isCritical: true });
    const expressionRead = createMilestone(c, { workItemId: mrna, name: "Expression data on shortlist", ownerId: farid, baselineDate: day(15), status: "in_progress" });
    const analyticsPack = createMilestone(c, { workItemId: mrna, name: "Analytical package ready", ownerId: chiara, baselineDate: day(13), status: "in_progress", isCritical: true });
    const stageGate = createGate(c, {
      workItemId: mrna,
      name: "Process lock review",
      decisionOwnerId: lead,
      baselineDate: day(-22),
      scientificQuestion: "Is the process good enough to fix for lead selection?",
      originalHypothesis: "dsRNA below 1% with cellulose clean-up.",
      evidenceRequired: "Three process runs with dsRNA and capping data.",
      criteria: ["dsRNA below 1%", "Capping above 95%"],
      milestoneIds: [processDone],
    });
    const leadGate = createGate(c, {
      workItemId: mrna,
      name: "Lead candidate selection",
      decisionOwnerId: lead,
      baselineDate: day(20),
      scientificQuestion: "Which sequence goes forward as the lead?",
      originalHypothesis: "At least one shortlisted sequence reaches 3x expression versus benchmark.",
      evidenceRequired: "Expression and stability data on the full shortlist.",
      criteria: ["Expression at least 3x benchmark", "Acceptable stability at 4 degrees C"],
      milestoneIds: [expressionRead, analyticsPack],
      ownerRecommendation: "Too early to call; two sequences are close.",
    });

    on(-90);
    completeMilestone(c, sequenceDone, day(-90));
    recordProgressSignal(c, { kind: "project", workItemId: mrna, rating: "on_track", note: "Shortlist agreed on the planned date", signalOn: day(-90) });
    on(-24);
    completeMilestone(c, processDone, day(-24));
    on(-22);
    const conditionalGo = recordGateDecision(c, {
      gateId: stageGate,
      outcome: "conditional_go",
      rationale: "Runs meet both criteria, but only with one supplier's cellulose.",
      resourcesAuthorised: "Continue at current staffing.",
      decidedById: lead,
      decidedOn: day(-22),
      nextReviewDate: day(30),
      conditions: [
        { description: "Qualify a second cellulose supplier", dueDate: day(30) },
        { description: "Document the clean-up step in the process description", dueDate: day(-5) },
      ],
    });
    on(-6);
    resolveGateCondition(c, { conditionId: conditionalGo.conditionIds[1] as string, status: "met", resolvedOn: day(-6), note: "Added in process description v3." });
    on(-4);
    recordProgressSignal(c, { kind: "project", workItemId: mrna, rating: "on_track", note: "Shortlist expression work is on plan", signalOn: day(-4) });

    // ---- Project: slipping ---------------------------------------------------------------------------
    on(-160);
    const lnp = createProject(c, {
      name: "LNP formulation optimisation",
      ownerId: daniel,
      priority: "high",
      strategicImportance: "high",
      isCritical: true,
      description: "Find a stable LNP formulation for the lead molecule.",
      deliverables: "Formulation specification and stability report.",
      baselineStartDate: day(-160),
      baselineEndDate: day(110),
      actualStartDate: day(-160),
      objectiveIds: [platform.id],
      requiredSkills: ["LNP formulation", "LC-MS"],
    });
    const screenDone = createMilestone(c, { workItemId: lnp, name: "Lipid screen complete", ownerId: daniel, baselineDate: day(-70), isCritical: true });
    const stabilityRead = createMilestone(c, { workItemId: lnp, name: "12-week stability read-out", ownerId: daniel, baselineDate: day(-14), status: "in_progress", isCritical: true });
    const formulationSpec = createMilestone(c, { workItemId: lnp, name: "Formulation specification", ownerId: daniel, baselineDate: day(40), isCritical: true });
    const formulationGate = createGate(c, {
      workItemId: lnp,
      name: "Formulation go/no-go",
      decisionOwnerId: lead,
      baselineDate: day(-5),
      scientificQuestion: "Is the lead formulation stable enough to carry forward?",
      originalHypothesis: "Particle size stays within 10% over 12 weeks at 4 degrees C.",
      evidenceRequired: "12-week stability data with size and encapsulation.",
      keyUncertainties: "Stability data may not be ready.",
      criteria: ["Size within 10% over 12 weeks", "Encapsulation above 90%"],
      milestoneIds: [stabilityRead],
    });
    on(-64);
    completeMilestone(c, screenDone, day(-64));
    recordProgressSignal(c, { kind: "project", workItemId: lnp, rating: "on_track", note: "Screen finished six days late, with good candidates", signalOn: day(-64) });
    on(-40);
    rebaselineMilestone(c, stabilityRead, day(-7), "Scope added: a third candidate entered the stability study.");
    on(-30);
    moveMilestoneForecast(c, stabilityRead, day(14), "Freezer excursion forced a restart of one arm.");
    moveMilestoneForecast(c, formulationSpec, day(61), "Follows the stability read-out.");
    moveProjectForecastEnd(c, lnp, day(135), "Stability restart pushes the end of the project.");
    on(-10);
    recordProgressSignal(c, { kind: "project", workItemId: lnp, rating: "at_risk", note: "Stability restart costs three weeks; the gate date is now exposed", signalOn: day(-10) });

    // ---- Project: blocked by the slipping one, and under-resourced ------------------------------------
    on(-110);
    const kit = createProject(c, {
      name: "GC-rich assembly kit",
      ownerId: anika,
      priority: "high",
      strategicImportance: "medium",
      isCritical: true,
      status: "active",
      description: "Package the polymerase route as an internal assembly kit.",
      deliverables: "Kit protocol and two validated batches.",
      baselineStartDate: day(-110),
      baselineEndDate: day(95),
      actualStartDate: day(-105),
      objectiveIds: [dna.id],
      requiredSkills: ["Cloning"],
    });
    const kitProtocol = createMilestone(c, { workItemId: kit, name: "Draft kit protocol", ownerId: anika, baselineDate: day(-30), isCritical: true });
    const kitBatch = createMilestone(c, { workItemId: kit, name: "First validated batch", ownerId: anika, baselineDate: day(14), isCritical: true });
    const kitGate = createGate(c, {
      workItemId: kit,
      name: "Kit release review",
      decisionOwnerId: lead,
      baselineDate: day(13),
      scientificQuestion: "Is the kit reliable enough to release internally?",
      originalHypothesis: "Two batches perform equivalently on the GC-rich panel.",
      evidenceRequired: "Batch comparison data.",
      criteria: ["Batches within 10% yield of each other"],
      milestoneIds: [kitBatch],
      hypothesisIds: [polymerase],
    });
    createDependency(c, { type: "requires_completion", blocker: { milestoneId: panelMilestone }, blocked: { milestoneId: kitBatch }, note: "The kit protocol uses the 10x run conditions." });
    createDependency(c, { type: "requires_completion", blocker: { milestoneId: stabilityRead }, blocked: { milestoneId: kitProtocol }, note: "Storage conditions come from the stability read-out." });
    createDependency(c, { type: "requires_start", blocker: { workItemId: lnp }, blocked: { workItemId: mrna }, note: "Lead selection needs formulation work under way." });
    // With the one above, mRNA and LNP wait on each other once their milestones roll up: the matrix shows a loop.
    createDependency(c, { type: "requires_completion", blocker: { milestoneId: expressionRead }, blocked: { milestoneId: formulationSpec }, note: "The specification is written for the shortlisted sequences." });
    // Already met, so the matrix has a tick to show.
    createDependency(c, { type: "requires_completion", blocker: { milestoneId: processDone }, blocked: { milestoneId: analyticsPack }, note: "Release assays run on the locked process." });
    on(-25);
    setMilestoneStatus(c, kitProtocol, "blocked", "Waiting on storage conditions from the stability read-out.");
    setWorkItemStatus(c, kit, "blocked", "The protocol can't be finished without the stability read-out.");
    recordProgressSignal(c, { kind: "project", workItemId: kit, rating: "off_track", note: "Blocked on the LNP stability read-out; first batch date will move", signalOn: day(-25) });

    // ---- Project: pivoted --------------------------------------------------------------------------------
    on(-140);
    const capping = createProject(c, {
      name: "Enzymatic capping route",
      ownerId: farid,
      priority: "medium",
      strategicImportance: "medium",
      description: "Replace co-transcriptional capping with an enzymatic route.",
      deliverables: "Capping protocol and cost comparison.",
      baselineStartDate: day(-140),
      baselineEndDate: day(60),
      actualStartDate: day(-140),
      objectiveIds: [platform.id],
    });
    const cappingHypothesis = createHypothesis(c, { objectiveId: platform.id, statement: "Enzymatic capping gives above 98% capping at lower cost", projectIds: [capping] });
    const cappingGate = createGate(c, {
      workItemId: capping,
      name: "Capping route feasibility",
      decisionOwnerId: lead,
      baselineDate: day(-30),
      scientificQuestion: "Is the enzymatic route viable at the target cost?",
      originalHypothesis: "Capping above 98% at no more than the current cost.",
      evidenceRequired: "Cost model and capping data.",
      criteria: ["Capping above 98%", "Cost no higher than the current process"],
      hypothesisIds: [cappingHypothesis],
    });
    createMilestone(c, { workItemId: capping, name: "Cost model complete", ownerId: farid, baselineDate: day(-35) }); // Overdue on purpose.
    on(-32);
    addEvidence(c, {
      kind: "file",
      title: "Capping cost model",
      uri: "file:///shared/capping/cost-model.xlsx",
      summary: "Enzyme cost is about three times the current process, even at scale.",
      recordedOn: day(-32),
      targets: [{ gateId: cappingGate }, { hypothesisId: cappingHypothesis }],
    });
    on(-30);
    const firstPivot = recordGateDecision(c, {
      gateId: cappingGate,
      outcome: "pivot",
      rationale: "Capping works, but enzyme cost rules the route out. Pivot to an improved cap analogue.",
      resourcesAuthorised: "0.6 FTE for the analogue work.",
      decidedById: lead,
      decidedOn: day(-30),
      nextReviewDate: day(60),
    });
    recordGateDecision(c, {
      gateId: cappingGate,
      outcome: "pivot",
      rationale: "Capping works, but enzyme cost rules the route out. Pivot to an improved cap analogue.",
      resourcesAuthorised: "0.8 FTE for the analogue work.",
      decidedById: lead,
      decidedOn: day(-30),
      nextReviewDate: day(60),
      correction: { supersedesId: firstPivot.id, reason: "Authorised resources were recorded incorrectly." },
    });
    setHypothesisStatus(c, cappingHypothesis, "refuted", "Viable technically, but about three times the target cost.");
    on(-28);
    recordProgressSignal(c, { kind: "project", workItemId: capping, rating: "at_risk", note: "Restarting on the cap analogue after the pivot", signalOn: day(-28) });
    on(-30);
    recordDecision(c, { workItemId: capping, category: "approach", title: "Drop enzymatic capping in favour of a cap analogue", rationale: "Follows the gate decision: cost rules out the enzymatic route.", decidedById: lead, decidedOn: day(-30) });

    // Restructuring: a gate moves to another work item and stays reachable.
    on(-18);
    const supplyGate = createGate(c, {
      workItemId: capping,
      name: "Analogue supply check",
      decisionOwnerId: lead,
      baselineDate: day(55),
      scientificQuestion: "Can the analogue be sourced at the volumes the lead molecule needs?",
      criteria: ["Two qualified suppliers"],
    });
    lockGateCriteria(c, supplyGate, "Agreed with the supply team before quotes came in.");
    moveGate(c, supplyGate, mrna, "Supply belongs with the lead molecule now the route has changed.");

    // ---- Risks -----------------------------------------------------------------------------------------------
    on(-35);
    createRisk(c, { workItemId: mrna, description: "All LC-MS release methods depend on one analyst", probability: 4, impact: 5, ownerId: lead, mitigation: "Train a second analyst.", reviewDate: day(-7) });
    createRisk(c, { workItemId: lnp, description: "A second freezer excursion would invalidate the stability study", probability: 2, impact: 5, ownerId: daniel, mitigation: "Move samples to a monitored freezer.", status: "mitigating", reviewDate: day(14) });
    createRisk(c, { workItemId: dna.id, description: "Polymerase supplier can't meet 10x volumes", probability: 3, impact: 4, ownerId: anika, mitigation: "Getting a second quote.", reviewDate: day(21) });
    createRisk(c, { workItemId: capping, description: "Cap analogue licence terms may be restrictive", probability: 2, impact: 2, ownerId: farid, reviewDate: day(60) });

    // ---- Decision log, including a correction ---------------------------------------------------------------
    on(-55);
    const priorityCall = recordDecision(c, { workItemId: platform.id, category: "priority", title: "Prioritise the mRNA candidate over the kit", rationale: "Preclinical timing matters more than internal efficiency this year.", decidedById: lead, decidedOn: day(-55) });
    on(-54);
    recordDecision(c, { workItemId: platform.id, category: "priority", title: "Prioritise the mRNA candidate over the kit until lead selection", rationale: "Preclinical timing matters more than internal efficiency until the lead is chosen.", decidedById: lead, decidedOn: day(-55), correction: { supersedesId: priorityCall, reason: "The decision was time-limited; the first entry left that out." } });
    on(-20);
    recordDecision(c, { workItemId: kit, category: "scope", title: "Drop the second construct class from the kit", rationale: "Not enough capacity while the project is blocked.", decidedById: lead, decidedOn: day(-20) });

    // ---- Allocations: Chiara over capacity across four items, and the only LC-MS analyst ----------------------
    on(-100);
    const start = day(-100);
    createAllocation(c, { personId: chiara, workItemId: mrna, startDate: start, endDate: null, mfte: 500 });
    createAllocation(c, { personId: chiara, workItemId: lnp, startDate: start, endDate: null, mfte: 400 });
    createAllocation(c, { personId: chiara, workItemId: dna.id, startDate: start, endDate: null, mfte: 200 });
    createAllocation(c, { personId: chiara, workItemId: kit, startDate: start, endDate: null, mfte: 200 });
    const benOnMrnaPast = createAllocation(c, { personId: ben, workItemId: mrna, startDate: start, endDate: null, mfte: 600 });
    createAllocation(c, { personId: ben, workItemId: capping, startDate: start, endDate: null, mfte: 200 });
    createAllocation(c, { personId: anika, workItemId: dna.id, startDate: start, endDate: null, mfte: 600 });
    createAllocation(c, { personId: anika, workItemId: kit, startDate: start, endDate: null, mfte: 300 });
    createAllocation(c, { personId: daniel, workItemId: lnp, startDate: start, endDate: null, mfte: 800 });
    createAllocation(c, { personId: daniel, workItemId: mrna, startDate: start, endDate: null, mfte: 100 });
    createAllocation(c, { personId: elena, workItemId: stability.id, startDate: start, endDate: null, mfte: 500 });
    createAllocation(c, { personId: elena, workItemId: mrna, startDate: start, endDate: null, mfte: 200 });
    createAllocation(c, { personId: farid, workItemId: capping, startDate: start, endDate: null, mfte: 600 });
    createAllocation(c, { personId: farid, workItemId: mrna, startDate: start, endDate: null, mfte: 300 });
    createAllocation(c, { personId: lead, workItemId: platform.id, startDate: start, endDate: null, mfte: 200 });

    on(-30);
    endAllocation(c, benOnMrnaPast, day(-31), "Stepping up to full process lead after the capping pivot.");
    createAllocation(c, { personId: ben, workItemId: mrna, startDate: day(-30), endDate: null, mfte: 800 });

    createRequirement(c, { workItemId: mrna, startDate: start, endDate: null, mfte: 1800 });
    createRequirement(c, { workItemId: mrna, skill: "LC-MS", startDate: start, endDate: null, mfte: 400 });
    createRequirement(c, { workItemId: lnp, startDate: start, endDate: null, mfte: 1200 });
    createRequirement(c, { workItemId: kit, startDate: start, endDate: null, mfte: 1500, note: "Two batches need a dedicated pair." });
    createRequirement(c, { workItemId: dna.id, startDate: start, endDate: null, mfte: 800 });
    createRequirement(c, { workItemId: capping, startDate: day(-30), endDate: day(60), mfte: 800 });

    // ---- A planned change, past the utilisation window so today's figures don't depend on it -------------------
    on(-2);
    setAllocationPeriod(c, { personId: elena, workItemId: mrna, startDate: day(60), endDate: null, mfte: 300, today: day(-2) });
    setRequirementPeriod(byAi, { workItemId: lnp, startDate: day(60), endDate: null, mfte: 900, today: day(-2) });

    // ---- Two months that didn't go as planned, one of them corrected twice ---------------------------------------
    on(-3);
    const lastMonth = addDays(startOfMonth(anchor), -1);
    recordActual(c, { personId: farid, workItemId: capping, month: lastMonth, mfte: 400, note: "A cell line failed, so he helped on mRNA for a week.", today: day(-3) });
    recordActual(c, { personId: farid, workItemId: mrna, month: lastMonth, mfte: 500, today: day(-3) });
    on(-1);
    recordActual(byAi, { personId: farid, workItemId: mrna, month: lastMonth, mfte: 450, note: "Corrected after checking the batch records.", today: day(-1) });

    // ---- Money (ADR 0011). Early in the story, so no item looks fresher than it should. Michal has no monthly cost,
    // so the platform objective shows what an uncosted person looks like. ---------------------------------------------
    on(-150);
    const month = (offset: number) => startOfMonth(day(offset));
    for (const [personId, monthlyCost] of [
      [anika, 7200],
      [ben, 8100],
      [chiara, 6400],
      [daniel, 6600],
      [elena, 7400],
      [farid, 6000],
    ] as const) {
      setCostRate(c, { personId, effectiveFrom: month(-200), monthlyCost });
    }
    setCostRate(c, { personId: anika, effectiveFrom: month(40), monthlyCost: 7600 });
    createCostLine(c, dna.id, { name: "Synthetic test constructs", category: "external_services", profile: "monthly", timing: "follows_work", amount: 2500, fromMonth: null, toMonth: null, monthAmounts: [] });

    on(-100);
    const lineFollowing = (name: string, category: "materials" | "external_services" | "equipment" | "other", amount: number) =>
      ({ name, category, profile: "monthly", timing: "follows_work", amount, fromMonth: null, toMonth: null, monthAmounts: [] }) as const;
    createCostLine(c, mrna, lineFollowing("IVT reagents and enzymes", "materials", 6500));
    createCostLine(c, mrna, { name: "Cell culture for expression", category: "materials", profile: "ramp_up", timing: "set_months", amount: 24000, fromMonth: month(-60), toMonth: month(30), monthAmounts: [] });
    createCostLine(c, mrna, {
      name: "Sequencing runs",
      category: "external_services",
      profile: "custom",
      timing: "set_months",
      amount: null,
      fromMonth: month(-90),
      toMonth: month(0),
      monthAmounts: [
        { month: month(-90), amount: 4200 },
        { month: addMonths(anchor, -1), amount: 3100 },
        { month: month(0), amount: 5600 },
      ],
    });
    createCostLine(c, lnp, lineFollowing("Lipids and consumables", "materials", 4000));
    createCostLine(c, lnp, { name: "Stability chamber hire", category: "equipment", profile: "spread", timing: "set_months", amount: 18000, fromMonth: month(-90), toMonth: month(30), monthAmounts: [] });
    createCostLine(c, kit, { name: "Polymerase, bulk order", category: "materials", profile: "spread", timing: "set_months", amount: 12000, fromMonth: month(20), toMonth: month(40), monthAmounts: [], note: "One invoice, spread over three months for finance." });
    on(-95);
    setBudget(c, { workItemId: mrna, today: day(-95), reason: "" });
    setBudget(c, { workItemId: lnp, today: day(-95), reason: "Agreed with finance at the portfolio review." });

    // The capping pivot adds the analogue, and the budget is re-baselined to take it in.
    on(-29);
    createCostLine(c, mrna, { name: "Cap analogue", category: "materials", profile: "spread", timing: "set_months", amount: 15000, fromMonth: month(-29), toMonth: month(60), monthAmounts: [] });
    setBudget(c, { workItemId: mrna, today: day(-29), reason: "The capping pivot adds the cap analogue, agreed at the gate." });

    // The freezer excursion forces a repeat stability arm. Nobody has re-baselined, so the project shows over budget.
    on(-30);
    createCostLine(c, lnp, { name: "Repeat stability arm (external lab)", category: "external_services", profile: "spread", timing: "set_months", amount: 26000, fromMonth: month(-30), toMonth: month(30), monthAmounts: [], note: "After the freezer excursion." });

    // ---- A what-if scenario, ready for Phase 3 -------------------------------------------------------------------
    const whatIf = createScenario(c, { name: "Move Anika 20% to the difficult-DNA objective", description: "Takes time from the kit while it's blocked." });
    createAllocation(c, { personId: anika, workItemId: dna.id, scenarioId: whatIf, startDate: day(1), endDate: day(90), mfte: 800 });
    createAllocation(c, { personId: anika, workItemId: kit, scenarioId: whatIf, startDate: day(1), endDate: day(90), mfte: 100 });
    createAllocation(c, { personId: chiara, workItemId: kit, scenarioId: whatIf, startDate: day(1), endDate: day(90), mfte: 0, note: "Removed in this scenario." });

    on(-12);
    const rejected = createScenario(c, { name: "Pull Ben onto the kit", description: "Tried while the kit was short of people." });
    createAllocation(c, { personId: ben, workItemId: kit, scenarioId: rejected, startDate: day(-11), endDate: day(60), mfte: 300 });
    on(-10);
    discardScenario(c, { scenarioId: rejected, reason: "It would put Ben well over capacity, and the mRNA work can't spare him." });

    // ---- Evidence retired, so the repository has something archived to show ----------------------------------------
    on(-6);
    const retired = addEvidence(c, { kind: "link", title: "Supplier datasheet, old revision", uri: "https://example.org/datasheets/polymerase-rev1", summary: "Superseded by revision 2.", recordedOn: day(-40), targets: [{ workItemId: kit }] });
    on(-5);
    archiveEvidence(c, retired, "The supplier replaced this revision.");

    // ---- Trend snapshots. The past ones are worked out from the finished demo data, so they're only approximate. ----
    for (const offset of [-70, -56, -42, -28, -14, 0]) {
      on(offset);
      takeSnapshot(c, day(offset));
    }

    return {
      anchor,
      people: { lead, anika, ben, chiara, daniel, elena, farid },
      objectives: { dna: dna.id, stability: stability.id, platform: platform.id },
      projects: { mrna, lnp, kit, capping },
      gates: { routeGate, scaleUpGate, stageGate, leadGate, formulationGate, kitGate, cappingGate, supplyGate },
    };
  });
}
