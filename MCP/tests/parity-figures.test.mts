// Capacity, scenarios, trends, settings and money: every figure equals what the app's own functions give.
import { describe, expect, it } from "vitest";
import { allocationTimeline } from "@/domain/allocation-timeline";
import { formatMonth, startOfMonth } from "@/domain/calendar-date";
import { formatMoney, rateIn } from "@/domain/finance";
import { buildMonthPlan } from "@/domain/plan-layers";
import { personLoads } from "@/domain/portfolio";
import { resourceConsumption } from "@/domain/resource-consumption";
import { personResourceRows, workResourceRows } from "@/domain/resource-views";
import { planPromotion, scenarioImpact } from "@/domain/scenario";
import { findSinglePointsOfFailure } from "@/domain/single-point-of-failure";
import { buildTimelineRows } from "@/domain/timeline";
import { workTrends } from "@/domain/trend-metrics";
import { nextDaysWindow, teamUtilisationPercent } from "@/domain/utilisation";
import { backupDatabase } from "@/server/data-transfer/backup";
import { getConsumptionFacts } from "@/server/queries/consumption";
import { getPersonDetail, listPeopleCapacity } from "@/server/queries/details";
import { getFinanceModel, itemMoney, listCostRates } from "@/server/queries/finance";
import { getPortfolioCounts } from "@/server/queries/overview";
import { getScenario, listScenarios } from "@/server/queries/scenarios";
import { listTrendRecords } from "@/server/queries/trends";
import { formatPercent } from "@/ui/format";
import { COST_CATEGORY_LABELS } from "@/ui/labels";
import { bothSides, idsOf, TEMPLATES, type Loose } from "./app-side.mts";

describe.each(TEMPLATES)("on the %s workspace", (template) => {
  it("get_resources matches People and Work as they stand now, and get_person agrees", async () => {
    const { ask, db, sqlite, snapshot, settings, today, capacity } = bothSides(template);
    const rows = personResourceRows(snapshot, today, settings);
    const people = await ask("get_resources", { view: "people" });
    expect(people.teamUtilisation).toBe(formatPercent(teamUtilisationPercent(rows.map((row) => row.load))));
    expect(people.items.map((row: Loose) => [row.id, row.allocated, row.available, row.utilisation, row.isOverCapacity, row.work.map((item: Loose) => [item.id, item.share])])).toEqual(
      rows.map((row) => [row.id, capacity(row.load.allocatedMfte), capacity(row.load.effectiveCapacityMfte), formatPercent(row.load.utilisationPercent), row.isOverCapacity, row.segments.map((segment) => [segment.workItemId, capacity(segment.mfte)])]),
    );
    const work = workResourceRows(snapshot, today, settings);
    expect((await ask("get_resources", { view: "work" })).items.map((row: Loose) => [row.id, row.allocated, row.required, row.shortfall, row.isUnderResourced, idsOf(row.people)])).toEqual(
      work.map((row) => [row.id, capacity(row.resources.allocatedMfte), row.resources.requiredMfte === null ? "Not set" : capacity(row.resources.requiredMfte), row.shortfallMfte > 0 ? capacity(row.shortfallMfte) : "None", row.resources.isUnderResourced, idsOf(row.people)]),
    );

    const loads = personLoads(snapshot, today, settings);
    for (const id of sqlite.prepare<[], string>("SELECT id FROM person").pluck().all()) {
      const answer = await ask("get_person", { id, limit: 100 });
      const detail = getPersonDetail(db, id);
      const load = loads.get(id);
      expect("archivedOn" in answer).toBe(load === undefined);
      if (load !== undefined) expect(answer.load).toMatchObject({ allocated: capacity(load.allocatedMfte), available: capacity(load.effectiveCapacityMfte), utilisation: formatPercent(load.utilisationPercent) });
      expect(answer.allocations.items.map((row: Loose) => `${row.workItem.id} ${row.share} ${row.from} ${row.to}`).sort()).toEqual(detail?.allocations.map((row) => `${row.workItemId} ${capacity(row.mfte)} ${row.startDate} ${row.endDate}`).sort());
      expect(answer.unavailability.map((row: Loose) => [row.from, row.to])).toEqual(detail?.unavailability.map((row) => [row.startDate, row.endDate]));
    }
  });

  it("get_resources matches the months ahead, for people and for work", async () => {
    const { ask, snapshot, settings, today, capacity } = bothSides(template);
    const timeline = allocationTimeline(snapshot, today, settings);
    const months = timeline.months.map((month) => formatMonth(month.month));
    expect((await ask("get_resources", { view: "people_ahead" })).items.map((row: Loose) => [row.id, row.months, row.work.map((item: Loose) => item.byMonth)])).toEqual(
      timeline.people.map((row) => [
        row.id,
        row.months.map(({ load, isOverCapacity }, index) => ({ month: months[index], allocated: capacity(load.allocatedMfte), available: capacity(load.effectiveCapacityMfte), utilisation: formatPercent(load.utilisationPercent), isOverCapacity })),
        row.work.map((item) => Object.fromEntries(item.months.map((mfte, index) => [months[index], capacity(mfte)]))),
      ]),
    );
    expect((await ask("get_resources", { view: "work_ahead" })).items.map((row: Loose) => [row.id, row.months])).toEqual(
      timeline.work.map((row) => [row.id, row.months.map((month, index) => ({ month: months[index], allocated: capacity(month.allocatedMfte), required: month.requiredMfte === null ? "Not set" : capacity(month.requiredMfte), people: month.peopleCount, isUnderResourced: month.isUnderResourced }))]),
    );
  });

  it("get_resources matches planned against actual, and marks as actual only what someone recorded", async () => {
    const { ask, db, settings, today, capacity } = bothSides(template);
    const report = resourceConsumption(getConsumptionFacts(db), today, settings.planningHorizonMonths);
    const whole = await ask("get_resources", { view: "planned_and_actual" });
    expect(idsOf(whole.items)).toEqual(idsOf(report.work));
    let recorded = 0;
    for (const [at, item] of report.work.entries()) {
      const shown = whole.items[at].months;
      expect(shown.map((month: Loose) => [month.planned, month.actual])).toEqual(item.months.map((month) => [capacity(month.plannedMfte), month.isCorrected ? capacity(month.actualMfte) : undefined]));
      // Whatever isn't marked really is as planned, so leaving it out loses nothing.
      for (const month of item.months) if (!month.isCorrected) expect(month.actualMfte).toBe(month.plannedMfte);
      const [named] = (await ask("get_resources", { view: "planned_and_actual", workItemId: item.id })).items;
      expect(idsOf(named.people)).toEqual(item.people.map((person) => person.personId));
      for (const [index, person] of item.people.entries()) {
        const kept = person.months.filter((month) => month.isCorrected || month.plannedMfte > 0);
        recorded += kept.filter((month) => month.isCorrected).length;
        expect(named.people[index].months.map((month: Loose) => [month.planned, month.actual, month.note ?? ""])).toEqual(kept.map((month) => [capacity(month.plannedMfte), month.isCorrected ? capacity(month.actualMfte) : undefined, month.note]));
      }
    }
    if (template === "demo") expect(recorded).toBeGreaterThan(0);
  });

  it("get_resources matches the timeline's People layer and the single points of failure", async () => {
    const { ask, db, snapshot, settings, today, capacity } = bothSides(template);
    const model = getFinanceModel(db);
    const rows = buildTimelineRows(snapshot, today);
    const monies = rows.map((row) => itemMoney(model, model.items.find((item) => item.id === row.id) as Loose, today, settings));
    const plan = buildMonthPlan({ activities: rows, finances: monies.map((money) => money.finance), people: listPeopleCapacity(db), allocations: model.facts.allocations, rowsBy: "item", budgets: monies.map((money) => money.budget?.amounts ?? null), periodSize: "month" });
    const booked = (await ask("get_resources", { view: "booked_by_period" })).items;
    expect(booked.map((person: Loose) => [person.id, person.booked])).toEqual(plan.people.map((person) => [person.id, Object.fromEntries(plan.periods.flatMap((period, index) => ((person.mfte[index] ?? 0) > 0 ? [[formatMonth(period.start), capacity(person.mfte[index] as number)]] : [])))]));

    const { skills, people } = findSinglePointsOfFailure(snapshot, nextDaysWindow(today, settings.utilisationWindowDays));
    const answer = await ask("get_resources", { view: "single_points_of_failure" });
    expect(answer.skills.map((gap: Loose) => [gap.skill, gap.onlyHolder?.id, idsOf(gap.neededBy)])).toEqual(skills.map((gap) => [gap.skillName, gap.holder?.id, idsOf(gap.workItems)]));
    expect(answer.people.map((row: Loose) => [row.person.id, row.workItem.id])).toEqual(people.map((row) => [row.person.id, row.workItem.id]));
  });

  it("get_scenario matches each scenario's page", async () => {
    const { ask, db, snapshot, settings, today, capacity } = bothSides(template);
    const scenarios = listScenarios(db);
    expect((await ask("get_scenario")).items.map((row: Loose) => [row.id, row.lines])).toEqual(scenarios.map((row) => [row.id, row.lineCount]));
    for (const { id, status } of scenarios) {
      const answer = await ask("get_scenario", { id });
      const lines = getScenario(db, id)?.lines ?? [];
      expect(answer.lines.map((line: Loose) => [line.person.id, line.workItem.id, line.from, line.to])).toEqual(lines.map((line) => [line.personId, line.workItemId, line.startDate, line.endDate]));
      expect("comparedWithThePlan" in answer).toBe(status === "open");
      if (status !== "open") continue;

      const impact = scenarioImpact(snapshot, lines, today, settings);
      const compared = answer.comparedWithThePlan;
      expect(idsOf(compared.people)).toEqual(idsOf(impact.people.filter((person) => person.isChanged)));
      expect(idsOf(compared.work)).toEqual(idsOf(impact.work.filter((item) => item.isChanged)));
      for (const person of compared.people) {
        const source = impact.people.find((row) => row.id === person.id);
        for (const period of person.periods) {
          const at = impact.windows.findIndex((window) => window.start === period.from);
          expect(period.scenario.allocated).toBe(capacity(source?.periods[at]?.scenario.allocatedMfte ?? -1));
          expect(period.plan.allocated).toBe(capacity(source?.periods[at]?.plan.allocatedMfte ?? -1));
        }
      }
      expect(compared.flagChanges.map((change: Loose) => [change.about, change.withThePlan, change.withTheScenario])).toEqual(impact.flagChanges.map((change) => [change.title, change.planReasons, change.scenarioReasons]));

      const promotion = planPromotion(snapshot, lines, today);
      expect([answer.promotingIt.wouldChange.length, answer.promotingIt.alreadyInThePlan.length, answer.promotingIt.tooLate.length, answer.promotingIt.cannotApply.length]).toEqual([promotion.steps.filter((step) => step.isChange).length, promotion.steps.filter((step) => !step.isChange).length, promotion.past.length, promotion.notApplicable.length]);
    }
  });

  it("get_trends matches the frozen snapshots", async () => {
    const { ask, db, capacity } = bothSides(template);
    const records = listTrendRecords(db);
    const { items } = await ask("get_trends", { limit: 100 });
    expect(items.map((row: Loose) => [row.takenOn, row.teamUtilisation, row.flagsToActOn, row.flagsToWatch, row.overdueMilestones, row.gatesAwaitingDecision, row.allocatedByPriority.High])).toEqual(
      [...records].reverse().map(({ takenOn, metrics }) => [takenOn, formatPercent(metrics.kpis.teamUtilisationPercent), metrics.flags.act, metrics.flags.watch, metrics.kpis.overdueMilestones, metrics.kpis.gatesAwaitingDecision, capacity(metrics.capacity.byPriority.high)]),
    );
    expect(idsOf((await ask("get_trends", { view: "work", limit: 100 })).items)).toEqual(idsOf(workTrends(records)));
  });

  it("get_workspace matches the settings, the counts and the backups on disk", async () => {
    const { ask, db, sqlite, settings, file } = bothSides(template);
    const before = await ask("get_workspace");
    expect(before.records).toEqual(getPortfolioCounts(db));
    expect(before.isEmpty).toBe(template === "empty");
    expect(before.settings["Standard hours per week"]).toBe(settings.standardHoursPerWeek);
    expect(before.settings["Critical risk score (probability × impact)"]).toBe(settings.criticalRiskScore);
    expect(before.backups.newest.total).toBe(0);
    await backupDatabase(sqlite, file.replace("rnd.sqlite", "backups"), "manual");
    const after = (await ask("get_workspace")).backups;
    expect(after).toMatchObject({ isOverdue: false, newest: { total: 1 } });
    expect(after.lastTaken).toBe(after.newest.items[0].taken);
  });

  it("get_finance matches each Costs tab and the timeline's Costs view", async () => {
    const { ask, db, snapshot, settings, today } = bothSides(template);
    const money = (amount: number) => formatMoney(amount, settings.currency);
    const model = getFinanceModel(db);
    const missing = new Map<string, unknown>();
    for (const item of model.items) {
      const { finance, comparison, budgetHistory } = itemMoney(model, item, today, settings);
      const answer = await ask("get_finance", { view: "work_item", id: item.id, period: "month" });
      expect(answer).toMatchObject({ forecast: money(comparison.forecastTotal), budget: comparison.budgetTotal === null ? "Not set" : money(comparison.budgetTotal) });
      expect(answer.status === "Over budget").toBe(comparison.isOverrun);
      expect(answer.peopleCost.map((row: Loose) => [row.id, row.total])).toEqual(finance.people.map((row) => [row.personId, money(row.total)]));
      expect(answer.budgetHistory).toHaveLength(budgetHistory.length);
      missing.set(item.id, answer.missingFromTheForecast);
      expect(idsOf(answer.costLines)).toEqual(idsOf(model.facts.lines.filter((line) => line.workItemId === item.id)));
      // The months add up to the whole, which nothing on this side works out.
      const plain = (text: string) => Number(text.replace(/[^\d.-]/g, ""));
      expect(answer.byPeriod.reduce((total: number, row: Loose) => total + plain(row.forecast), 0)).toBe(comparison.forecastTotal);
      expect(answer.byCategory.reduce((total: number, row: Loose) => total + plain(row.forecast), 0)).toBe(comparison.forecastTotal);
    }

    const rows = buildTimelineRows(snapshot, today);
    const monies = rows.map((row) => itemMoney(model, model.items.find((item) => item.id === row.id) as Loose, today, settings));
    const plan = buildMonthPlan({ activities: rows, finances: monies.map((row) => row.finance), people: listPeopleCapacity(db), allocations: model.facts.allocations, rowsBy: "item", budgets: monies.map((row) => row.budget?.amounts ?? null), periodSize: "quarter" });
    const whole = await ask("get_finance", { limit: 100 });
    expect(whole).toMatchObject({ forecast: money(plan.grandTotal), itemsOverBudget: monies.filter((row) => row.comparison.isOverrun).length, itemsWithABudget: monies.filter((row) => row.budget !== null).length });
    expect(whole.byPeriod.map((row: Loose) => [row.forecast, row.forecastSoFar])).toEqual(plan.periods.map((_, index) => [money(plan.total[index] ?? 0), money(plan.cumulative[index] ?? 0)]));
    for (const row of whole.items) expect(row.missingFromTheForecast ?? [], row.name).toEqual(missing.get(row.id));
    expect(whole.byCategory).toEqual(plan.byCategory.map((row) => ({ category: COST_CATEGORY_LABELS[row.category], forecast: money(row.total) })));

    for (const person of (await ask("get_finance", { view: "rates", limit: 100 })).items) {
      const rates = listCostRates(db, person.id);
      const now = rateIn(rates, person.id, startOfMonth(today));
      expect(person.thisMonth).toBe(now === null ? "Not set" : money(now));
      expect(person.rates.map((rate: Loose) => rate.monthlyCost)).toEqual(rates.map((rate) => money(rate.monthlyCost)));
    }
  });
});
