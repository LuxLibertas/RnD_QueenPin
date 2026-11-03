import { setAllocationPeriodAction } from "@/app/people/actions";
import { setRequirementPeriodAction } from "@/app/projects/actions";
import { capacityUnitLabel, mfteInDisplayUnit } from "@/app/_panels/person-panels";
import type { PlannedPeriod } from "@/domain/allocation-timeline";
import type { AppSettings } from "@/domain/settings";
import { DateField, Hidden, NumberField, SelectField, type SelectOption } from "@/ui/forms/Fields";
import { SidePanel } from "@/ui/forms/SidePanel";
import { formatCapacity, formatDate } from "@/ui/format";
import forms from "@/ui/forms/forms.module.css";

function PeriodList({ periods, settings }: { periods: readonly PlannedPeriod[]; settings: AppSettings }) {
  if (periods.length === 0) return <p className={forms.hint}>Nothing planned from today on.</p>;
  return (
    <ul className={forms.hint}>
      {periods.map((period) => (
        <li key={period.start}>
          {formatDate(period.start)} {period.end === null ? "onwards" : `to ${formatDate(period.end)}`}: {formatCapacity(period.mfte, settings.capacityDisplay, settings.standardHoursPerWeek)}
        </li>
      ))}
    </ul>
  );
}

function PeriodFields({ current, settings, today }: { current: number; settings: AppSettings; today: string }) {
  return (
    <>
      <DateField label="From" name="startDate" required defaultValue={today} hint="Today at the earliest. Earlier dates stay as the plan stood." />
      <DateField label="To" name="endDate" hint="Leave empty if it continues." />
      <NumberField label={`Amount (${capacityUnitLabel(settings.capacityDisplay)})`} name="value" required min={0} defaultValue={mfteInDisplayUnit(current, settings)} hint="Zero removes the time for this period." />
    </>
  );
}

export function AllocationPeriodPanel({ personId, personName, workItemId, workItemName, periods, settings, today }: { personId: string; personName: string; workItemId: string; workItemName: string; periods: readonly PlannedPeriod[]; settings: AppSettings; today: string }) {
  const current = periods.find((period) => period.start <= today)?.mfte ?? 0;
  return (
    <SidePanel label="Change" ariaLabel={`Change ${personName} on ${workItemName}`} variant="quiet" title={`${personName} on ${workItemName}`} description="Set one amount for a period. Anything already planned for those dates is replaced, and what comes after carries on." action={setAllocationPeriodAction} submitLabel="Save">
      <Hidden name="personId" value={personId} />
      <Hidden name="workItemId" value={workItemId} />
      <PeriodList periods={periods} settings={settings} />
      <PeriodFields current={current} settings={settings} today={today} />
    </SidePanel>
  );
}

export function AddAllocationPeriodPanel({ personId, personName, workOptions, settings, today }: { personId: string; personName: string; workOptions: readonly SelectOption[]; settings: AppSettings; today: string }) {
  return (
    <SidePanel label="Add work" ariaLabel={`Add work for ${personName}`} variant="quiet" title={`Add work for ${personName}`} action={setAllocationPeriodAction} submitLabel="Save">
      <Hidden name="personId" value={personId} />
      <SelectField label="Work" name="workItemId" required options={workOptions} />
      <PeriodFields current={0} settings={settings} today={today} />
    </SidePanel>
  );
}

export function RequirementPeriodPanel({ workItemId, workItemName, periods, settings, today }: { workItemId: string; workItemName: string; periods: readonly PlannedPeriod[]; settings: AppSettings; today: string }) {
  const current = periods.find((period) => period.start <= today)?.mfte ?? 0;
  return (
    <SidePanel label="Change" ariaLabel={`Change what ${workItemName} requires`} variant="quiet" title={`What ${workItemName} requires`} description="Set one amount for a period. Requirements for a particular skill are separate and stay as they are." action={setRequirementPeriodAction} submitLabel="Save">
      <Hidden name="workItemId" value={workItemId} />
      <PeriodList periods={periods} settings={settings} />
      <PeriodFields current={current} settings={settings} today={today} />
    </SidePanel>
  );
}
