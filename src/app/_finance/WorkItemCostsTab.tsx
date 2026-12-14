import type { CalendarDate } from "@/domain/calendar-date";
import type { AppSettings } from "@/domain/settings";
import type { TimelineRow } from "@/domain/timeline";
import type { Db } from "@/server/db/client";
import { getItemMoney } from "@/server/queries/finance";
import { listPeopleCapacity } from "@/server/queries/details";
import { CostsTab } from "./CostsTab";
import type { PeriodSize } from "@/domain/finance";

/** The Costs tab of a project or an objective: loads its money and lays it out. */
export function WorkItemCostsTab({
  db,
  workItemId,
  basePath,
  periodSize,
  today,
  settings,
  timelineRow,
  canEdit,
}: {
  db: Db;
  workItemId: string;
  /** Such as "/projects/abc", for the months and quarters links. */
  basePath: string;
  periodSize: PeriodSize;
  today: CalendarDate;
  settings: AppSettings;
  /** Its row on the Gantt, when it's current work. */
  timelineRow: TimelineRow | null;
  canEdit: boolean;
}) {
  const loaded = getItemMoney(db, workItemId, today, settings);
  if (!loaded) return null;
  const { model, money } = loaded;
  const activity = timelineRow
    ? { id: timelineRow.id, name: timelineRow.name, kind: timelineRow.kind, barStart: timelineRow.barStart, barEnd: timelineRow.barEnd, isOpenEnded: timelineRow.isOpenEnded, markers: timelineRow.markers }
    : { id: money.item.id, name: money.item.name, kind: money.item.kind, barStart: money.item.span.start, barEnd: money.item.span.end, isOpenEnded: false, markers: [] };
  return (
    <CostsTab
      money={money}
      model={model}
      activity={activity}
      people={listPeopleCapacity(db)}
      currency={settings.currency}
      tolerancePercent={settings.budgetTolerancePercent}
      periodSize={periodSize}
      periodHref={{ month: `${basePath}?tab=costs`, quarter: `${basePath}?tab=costs&period=quarter` }}
      today={today}
      canEdit={canEdit}
    />
  );
}
