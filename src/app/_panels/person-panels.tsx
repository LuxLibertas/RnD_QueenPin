import { addUnavailabilityAction, createPersonAction, updatePersonAction } from "@/app/people/actions";
import type { CapacityDisplayUnit } from "@/domain/capacity";
import { mfteToFtePercent, mfteToHoursPerWeek } from "@/domain/capacity";
import type { AppSettings } from "@/domain/settings";
import type { PersonDetail } from "@/server/queries/details";
import { DateField, Hidden, NumberField, SelectField, TextArea, TextField } from "@/ui/forms/Fields";
import { UNAVAILABILITY_OPTIONS } from "@/ui/forms/options";
import { SidePanel } from "@/ui/forms/SidePanel";

export function capacityUnitLabel(unit: CapacityDisplayUnit): string {
  return unit === "fte_percent" ? "% FTE" : "hours per week";
}

export function mfteInDisplayUnit(mfte: number, settings: Pick<AppSettings, "capacityDisplay" | "standardHoursPerWeek">): number {
  const value = settings.capacityDisplay === "fte_percent" ? mfteToFtePercent(mfte) : mfteToHoursPerWeek(mfte, settings.standardHoursPerWeek);
  return Number(value.toFixed(2));
}

export function NewPersonPanel({ settings, defaultOpen }: { settings: AppSettings; defaultOpen?: boolean }) {
  return (
    <SidePanel label="Add a person" variant="primary" title="Add a person" action={createPersonAction} submitLabel="Add person" defaultOpen={defaultOpen}>
      <TextField label="Name" name="name" required />
      <TextField label="Role" name="role" />
      <NumberField label={`Available capacity (${capacityUnitLabel(settings.capacityDisplay)})`} name="capacity" required min={0} defaultValue={mfteInDisplayUnit(1000, settings)} />
      <TextField label="Skills" name="skills" hint="Separate with commas." />
      <TextArea label="Notes" name="notes" />
    </SidePanel>
  );
}

export function EditPersonPanel({ person, settings }: { person: PersonDetail; settings: AppSettings }) {
  return (
    <SidePanel revision={person.revision} label="Edit" title="Edit this person" action={updatePersonAction} submitLabel="Save">
      <Hidden name="id" value={person.id} />
      <TextField label="Name" name="name" required defaultValue={person.name} />
      <TextField label="Role" name="role" defaultValue={person.role} />
      <NumberField label={`Available capacity (${capacityUnitLabel(settings.capacityDisplay)})`} name="capacity" required min={0} defaultValue={mfteInDisplayUnit(person.capacityMfte, settings)} />
      <TextField label="Skills" name="skills" hint="Separate with commas." defaultValue={person.skills.join(", ")} />
      <TextArea label="Notes" name="notes" defaultValue={person.notes} />
    </SidePanel>
  );
}

export function UnavailabilityPanel({ personId, today }: { personId: string; today: string }) {
  return (
    <SidePanel label="Add unavailability" title="Add unavailability" description="This reduces effective capacity for the period." action={addUnavailabilityAction} submitLabel="Save">
      <Hidden name="id" value={personId} />
      <SelectField label="Kind" name="kind" required options={UNAVAILABILITY_OPTIONS} defaultValue="leave" />
      <DateField label="From" name="startDate" required defaultValue={today} />
      <DateField label="To" name="endDate" hint="Leave empty if it continues, such as a change of working pattern." />
      <NumberField label="Share of capacity lost (%)" name="capacityLostPercent" required min={1} max={100} defaultValue={100} />
      <TextField label="Note" name="note" />
    </SidePanel>
  );
}
