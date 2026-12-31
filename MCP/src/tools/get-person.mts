// One person's page.
import { z } from "zod";
import { buildAttention } from "@/domain/attention";
import { isOverCapacity, nextDaysWindow, personLoad } from "@/domain/utilisation";
import { getPersonDetail } from "@/server/queries/details";
import { formatPercent } from "@/ui/format";
import { STATUS_LABELS } from "@/ui/labels";
import { unavailabilityView } from "../records.mts";
import { limited, readTool, revisionFor, unknownId, visibleHistory } from "./shared.mts";
import { allocationView, flagsOn, historyView, localTime, refView } from "./views.mts";

export const getPerson = readTool({
  name: "get_person",
  title: "One person",
  description: "One person's role, skills, capacity, load over the coming weeks, allocations (now, future, past, and on stopped work), leave, and the work they own.",
  input: z.strictObject({
    id: z.string().describe("From find_items or another tool"),
    limit: z.int().min(1).max(100).default(20).describe("Most allocations and history records"),
  }),
  withheld: "this person's cost rates and history about them are left out.",
  run: (session, { id, limit }) => {
    const { db, snapshot, settings, today, capacity } = session;
    const person = getPersonDetail(db, id);
    if (person === null) throw unknownId(db, id, "person");
    const load = personLoad(
      person.capacityMfte,
      person.allocations.filter((row) => row.isOnCurrentWork).map((row) => ({ start: row.startDate, end: row.endDate, mfte: row.mfte })),
      person.unavailability.map((row) => ({ start: row.startDate, end: row.endDate, capacityLostPermille: row.capacityLostPermille })),
      nextDaysWindow(today, settings.utilisationWindowDays),
    );
    const when = (row: { isOnCurrentWork: boolean; startDate: string; endDate: string | null }) =>
      !row.isOnCurrentWork ? "On stopped or finished work, so not counted" : row.startDate > today ? "Future" : row.endDate !== null && row.endDate < today ? "Past" : "Now";
    const more = "Raise the limit to see more.";
    return {
      id: person.id,
      name: person.name,
      ...revisionFor(session, "person", id),
      ...(person.archivedAt === null ? {} : { archivedOn: localTime(person.archivedAt) }),
      role: person.role,
      notes: person.notes,
      skills: person.skills,
      contractedCapacity: capacity(person.capacityMfte),
      load: {
        allocated: capacity(load.allocatedMfte),
        available: capacity(load.effectiveCapacityMfte),
        utilisation: formatPercent(load.utilisationPercent),
        isOverCapacity: isOverCapacity(load, settings.overAllocationTolerancePercent),
        basis: `Planned, averaged over the next ${settings.utilisationWindowDays} days`,
      },
      flags: flagsOn(buildAttention(snapshot, today, settings), [`person:${id}`]),
      allocations: limited([...person.allocations].sort((a, b) => b.startDate.localeCompare(a.startDate)).map((row) => {
        const { workItem, share, from, to } = allocationView(session, row);
        return { workItem, share, from, to, when: when(row) };
      }), limit, more),
      unavailability: person.unavailability.map(unavailabilityView),
      owns: person.owned.map((item) => ({ ...refView(item), status: STATUS_LABELS[item.status] })),
      history: limited(visibleHistory(session, person.changes).map(historyView), limit, more),
    };
  },
});
