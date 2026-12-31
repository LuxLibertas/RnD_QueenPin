// Who works on what: now, ahead, and looking back.
import { eq } from "drizzle-orm";
import { z } from "zod";
import { allocationTimeline } from "@/domain/allocation-timeline";
import { skillGapReason, solePersonReason } from "@/domain/attention";
import { formatMonth, type CalendarDate, type DateRange } from "@/domain/calendar-date";
import { utilisationPercent } from "@/domain/capacity";
import { buildMonthPlan } from "@/domain/plan-layers";
import { allocationsOnCurrentWork, isCurrentWork } from "@/domain/portfolio";
import { resourceConsumption } from "@/domain/resource-consumption";
import { personResourceRows, workResourceRows } from "@/domain/resource-views";
import { findSinglePointsOfFailure } from "@/domain/single-point-of-failure";
import { buildTimelineRows } from "@/domain/timeline";
import { effectiveCapacityOnDay, isOverCapacity, nextDaysWindow, teamUtilisationPercent, type PersonLoad } from "@/domain/utilisation";
import { personSkill, skill } from "@/server/db/schema";
import { getConsumptionFacts } from "@/server/queries/consumption";
import { listPeopleCapacity } from "@/server/queries/details";
import { getFinanceModel, itemMoney } from "@/server/queries/finance";
import { formatPercent } from "@/ui/format";
import { periodLabel } from "../wording.mts";
import { checkFilter, limited, page, paging, readTool, WORK, type Session } from "./shared.mts";
import { refView, resourcesView } from "./views.mts";

interface Query {
  personId?: string | undefined;
  workItemId?: string | undefined;
  period: "month" | "quarter";
  paged: { limit: number; offset: number };
}

const wants = (wanted: string | undefined, id: string) => wanted === undefined || wanted === id;

function loadView({ capacity }: Session, load: PersonLoad, isOver: boolean) {
  return { allocated: capacity(load.allocatedMfte), available: capacity(load.effectiveCapacityMfte), utilisation: formatPercent(load.utilisationPercent), isOverCapacity: isOver };
}

function people(session: Session, { personId, workItemId, paged }: Query) {
  const { db, snapshot, settings, today, capacity } = session;
  const skills = db.select({ personId: personSkill.personId, name: skill.name }).from(personSkill).innerJoin(skill, eq(skill.id, personSkill.skillId)).all();
  const rows = personResourceRows(snapshot, today, settings);
  return {
    basis: `Planned, averaged over the weekdays of the next ${settings.utilisationWindowDays} days. Available is capacity less leave.`,
    teamUtilisation: formatPercent(teamUtilisationPercent(rows.map((row) => row.load))),
    ...page(
      rows
        .filter((row) => wants(personId, row.id) && (workItemId === undefined || row.segments.some((segment) => segment.workItemId === workItemId)))
        .map((row) => ({
          id: row.id,
          name: row.name,
          role: row.role,
          skills: skills.filter((item) => item.personId === row.id).map((item) => item.name).sort(),
          contractedCapacity: capacity(row.load.capacityMfte),
          ...loadView(session, row.load, row.isOverCapacity),
          work: row.segments.map((segment) => ({ ...refView({ id: segment.workItemId, name: segment.name, kind: segment.kind }), share: capacity(segment.mfte) })),
        })),
      paged,
    ),
  };
}

function work(session: Session, { personId, workItemId, paged }: Query) {
  const { snapshot, settings, today, capacity } = session;
  return page(
    workResourceRows(snapshot, today, settings)
      .filter((row) => wants(workItemId, row.id) && (personId === undefined || row.people.some((person) => person.id === personId)))
      .map((row) => ({
        ...refView(row),
        isCritical: row.isCritical,
        ...resourcesView(session, row.resources),
        shortfall: row.shortfallMfte > 0 ? capacity(row.shortfallMfte) : "None",
        people: row.people.map((person) => ({ id: person.id, name: person.name, share: capacity(person.mfte) })),
        ...(row.solePerson === null ? {} : { warning: solePersonReason(row.solePerson) }),
      })),
    paged,
  );
}

/** The Allocations page's grid for today itself, which can differ from the average over the weeks ahead. */
function todayOnly(session: Session, { personId, workItemId, paged }: Query) {
  const { snapshot, settings, today, capacity } = session;
  const covers = (range: DateRange, day: CalendarDate) => range.start <= day && (range.end === null || range.end >= day);
  const counted = allocationsOnCurrentWork(snapshot).filter((row) => covers(row, today));
  const names = new Map(snapshot.workItems.map((item) => [item.id, item]));
  const totalOf = (rows: readonly { mfte: number }[]) => rows.reduce((total, row) => total + row.mfte, 0);
  const staffing = snapshot.workItems
    .filter((item) => isCurrentWork(item) && wants(workItemId, item.id) && (personId === undefined || counted.some((row) => row.personId === personId && row.workItemId === item.id)))
    .map((item) => {
      const needed = totalOf(snapshot.requirements.filter((row) => row.workItemId === item.id && row.skillId === null && covers(row, today)));
      return { ...refView(item), allocated: capacity(totalOf(counted.filter((row) => row.workItemId === item.id))), required: needed > 0 ? capacity(needed) : "Not set" };
    });
  const people = page(
    snapshot.people
      .filter((person) => wants(personId, person.id))
      .map((person) => {
        const own = counted.filter((row) => row.personId === person.id);
        const allocatedMfte = totalOf(own);
        const available = effectiveCapacityOnDay(person.capacityMfte, snapshot.unavailability.filter((row) => row.personId === person.id), today);
        const utilisation = utilisationPercent(allocatedMfte, available);
        return {
          id: person.id,
          name: person.name,
          allocated: capacity(allocatedMfte),
          available: capacity(available),
          utilisation: formatPercent(utilisation),
          isOverCapacity: isOverCapacity({ allocatedMfte, utilisationPercent: utilisation }, settings.overAllocationTolerancePercent),
          work: own.flatMap((row) => {
            const item = names.get(row.workItemId);
            return item === undefined || !wants(workItemId, item.id) ? [] : [{ ...refView(item), share: capacity(row.mfte) }];
          }),
        };
      })
      .filter((row) => workItemId === undefined || row.work.length > 0),
    paged,
  );
  return { basis: "Planned for today alone", ...people, workItems: limited(staffing, paged.limit, "Raise the limit to see more.") };
}

const planBasis = "Planned averages for each month's weekdays. The current month counts from today.";

function peopleAhead(session: Session, { personId, workItemId, paged }: Query) {
  const { snapshot, settings, today, capacity } = session;
  const timeline = allocationTimeline(snapshot, today, settings);
  const label = (index: number) => formatMonth(timeline.months[index]?.month as string);
  return {
    basis: planBasis,
    ...page(
      timeline.people
        .filter((row) => wants(personId, row.id) && (workItemId === undefined || row.work.some((item) => item.workItemId === workItemId)))
        .map((row) => ({
          id: row.id,
          name: row.name,
          months: row.months.map(({ load, isOverCapacity: isOver }, index) => ({ month: label(index), ...loadView(session, load, isOver) })),
          work: row.work.map((item) => ({ ...refView({ id: item.workItemId, name: item.name, kind: item.kind }), byMonth: Object.fromEntries(item.months.map((mfte, index) => [label(index), capacity(mfte)])) })),
        })),
      paged,
    ),
  };
}

function workAhead({ snapshot, settings, today, capacity }: Session, { personId, workItemId, paged }: Query) {
  const timeline = allocationTimeline(snapshot, today, settings);
  const isOn = (id: string) => personId === undefined || timeline.people.some((person) => person.id === personId && person.work.some((item) => item.workItemId === id));
  return {
    basis: planBasis,
    ...page(
      timeline.work
        .filter((row) => wants(workItemId, row.id) && isOn(row.id))
        .map((row) => ({
          ...refView(row),
          months: row.months.map((month, index) => ({
            month: formatMonth(timeline.months[index]?.month as string),
            allocated: capacity(month.allocatedMfte),
            required: month.requiredMfte === null ? "Not set" : capacity(month.requiredMfte),
            people: month.peopleCount,
            isUnderResourced: month.isUnderResourced,
          })),
        })),
      paged,
    ),
  };
}

/** A month says "actual" only where someone recorded one, which keeps recorded and assumed time visibly apart. */
function plannedAndActual({ db, settings, today, capacity }: Session, { personId, workItemId, paged }: Query) {
  const report = resourceConsumption(getConsumptionFacts(db), today, settings.planningHorizonMonths);
  const isNamed = personId !== undefined || workItemId !== undefined;
  const monthView = (month: { plannedMfte: number; actualMfte: number; isCorrected: boolean }, index: number) => ({
    month: formatMonth(report.months[index]?.month as string),
    planned: capacity(month.plannedMfte),
    ...(month.isCorrected ? { actual: capacity(month.actualMfte) } : {}),
  });
  return {
    basis: 'Averages per weekday. Nothing is measured. A month has "actual" only where the user recorded that it went differently. Any other month is assumed to have gone as planned.',
    ...(isNamed ? {} : { note: "People are listed only where something was recorded. Name a workItemId or personId for everyone's months." }),
    ...page(
      report.work
        .filter((item) => wants(workItemId, item.id) && (personId === undefined || item.people.some((person) => person.personId === personId)))
        .map((item) => ({
          ...refView(item),
          ...(item.isArchived ? { isArchived: true } : item.isCurrent ? {} : { isStopped: true }),
          months: item.months.map((month, index) => ({ ...monthView(month, index), required: month.requiredMfte === null ? "Not set" : capacity(month.requiredMfte) })),
          people: item.people
            .filter((person) => wants(personId, person.personId) && (isNamed || person.months.some((month) => month.isCorrected)))
            .map((person) => ({
              id: person.personId,
              name: person.personName,
              ...(person.isPersonArchived ? { isArchived: true } : {}),
              months: person.months.flatMap((month, index) => (month.isCorrected || (isNamed && month.plannedMfte > 0) ? [{ ...monthView(month, index), ...(month.note === "" ? {} : { note: month.note }) }] : [])),
            })),
        })),
      paged,
    ),
  };
}

/** The timeline's People layer. Its span also depends on cost lines, so with finance off it covers only the work and bookings. */
function booked({ db, snapshot, settings, today, config, capacity }: Session, { personId, workItemId, period, paged }: Query) {
  const full = getFinanceModel(db);
  const model = config.includeFinance ? full : { ...full, rates: [], budgets: [], facts: { ...full.facts, rates: [], lines: [] } };
  const rows = buildTimelineRows(snapshot, today).filter((row) => wants(workItemId, row.id));
  const monies = rows.flatMap((row) => {
    const item = model.items.find((candidate) => candidate.id === row.id);
    return item === undefined ? [] : [itemMoney(model, item, today, settings)];
  });
  const plan = buildMonthPlan({ activities: rows, finances: monies.map((money) => money.finance), people: listPeopleCapacity(db), allocations: model.facts.allocations, rowsBy: "item", budgets: monies.map((money) => money.budget?.amounts ?? null), periodSize: period });
  return {
    basis: `Planned bookings on current work, past and future, averaged over each ${period}'s weekdays. Empty periods are left out.`,
    ...page(
      plan.people
        .filter((person) => wants(personId, person.id))
        .map((person) => ({
          id: person.id,
          name: person.name,
          contractedCapacity: capacity(person.capacityMfte),
          booked: Object.fromEntries(plan.periods.flatMap((item, index) => ((person.mfte[index] ?? 0) > 0 ? [[periodLabel(item), capacity(person.mfte[index] as number)]] : []))),
        })),
      paged,
    ),
  };
}

function singlePoints({ snapshot, settings, today }: Session, { personId, workItemId }: Query) {
  const { skills, people: sole } = findSinglePointsOfFailure(snapshot, nextDaysWindow(today, settings.utilisationWindowDays));
  return {
    basis: "Critical work only",
    skills: skills
      .filter((gap) => (personId === undefined || gap.holder?.id === personId) && (workItemId === undefined || gap.workItems.some((item) => item.id === workItemId)))
      .map((gap) => ({ skill: gap.skillName, onlyHolder: gap.holder, neededBy: gap.workItems.map(refView), reason: skillGapReason(gap) })),
    people: sole.filter((row) => wants(personId, row.person.id) && wants(workItemId, row.workItem.id)).map((row) => ({ person: row.person, workItem: refView(row.workItem), reason: solePersonReason(row) })),
  };
}

const VIEWS = { people, work, today: todayOnly, people_ahead: peopleAhead, work_ahead: workAhead, planned_and_actual: plannedAndActual, booked_by_period: booked, single_points_of_failure: singlePoints };
type View = keyof typeof VIEWS;

export const getResources = readTool({
  name: "get_resources",
  title: "People and capacity",
  description: [
    "Who is on what, and whether there's enough of them. Choose a view:",
    "people: each person's load, skills and work over the coming weeks, most stretched first.",
    "work: each item's staffing against its need, biggest shortfall first.",
    "today: allocations and needs on this very day.",
    "people_ahead, work_ahead: month by month over the planning horizon.",
    "planned_and_actual: recent months, looking back.",
    "booked_by_period: bookings per month or quarter, past and future.",
    "single_points_of_failure: critical work relying on one person or skill.",
  ].join("\n"),
  input: z.strictObject({
    view: z.enum(Object.keys(VIEWS) as [View, ...View[]]).default("people"),
    personId: z.string().optional().describe("Only this person, and in the views of work, only what they're on"),
    workItemId: z.string().optional().describe("Only this objective or project"),
    period: z.enum(["month", "quarter"]).default("month").describe("For booked_by_period"),
    ...paging(15),
  }),
  run: (session, { view, personId, workItemId, period, ...paged }) => {
    // Looking back includes archived work, and bookings include people who have since been archived.
    checkFilter(session.db, personId, ["Person"], { hasArchived: view === "planned_and_actual" || view === "booked_by_period" });
    checkFilter(session.db, workItemId, WORK, { hasArchived: view === "planned_and_actual" });
    return { view, ...VIEWS[view](session, { personId, workItemId, period, paged }) };
  },
});
