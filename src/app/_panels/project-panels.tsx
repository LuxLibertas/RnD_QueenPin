import { linkProjectAction } from "@/app/objectives/actions";
import { commitProjectBaselineAction, createProjectAction, rebaselineProjectAction, recordHealthAction, setRequirementAction, updateProjectAction } from "@/app/projects/actions";
import type { Named, ProjectDetail } from "@/server/queries/details";
import { CheckboxField, CheckboxGroup, DateField, Hidden, NumberField, SelectField, TextArea, TextField } from "@/ui/forms/Fields";
import { HEALTH_OPTIONS, IMPORTANCE_OPTIONS, optionsWithSaved, PRIORITY_OPTIONS, PROJECT_STATUS_OPTIONS } from "@/ui/forms/options";
import { SidePanel } from "@/ui/forms/SidePanel";

function asOptions(rows: readonly Named[]) {
  return rows.map((row) => ({ value: row.id, label: row.name }));
}

export function NewProjectPanel({ people, objectives, defaultOpen }: { people: readonly Named[]; objectives: readonly Named[]; defaultOpen?: boolean }) {
  return (
    <SidePanel label="New project" variant="primary" title="New project" action={createProjectAction} submitLabel="Create project" defaultOpen={defaultOpen}>
      <TextField label="Name" name="name" required />
      <SelectField label="Owner" name="ownerId" options={asOptions(people)} noneLabel="No owner yet" />
      <SelectField label="Status" name="status" required options={PROJECT_STATUS_OPTIONS} defaultValue="planned" />
      <SelectField label="Priority" name="priority" required options={PRIORITY_OPTIONS} defaultValue="medium" />
      <SelectField label="Strategic importance" name="strategicImportance" required options={IMPORTANCE_OPTIONS} defaultValue="medium" />
      <CheckboxField label="Critical" name="isCritical" />
      <TextArea label="Description" name="description" />
      <TextArea label="Deliverables" name="deliverables" />
      <DateField label="Planned start" name="baselineStartDate" hint="Setting dates commits the baseline. After that, slippage moves the forecast." />
      <DateField label="Target completion" name="baselineEndDate" />
      <CheckboxGroup legend="Contributes to" name="objectiveIds" options={asOptions(objectives)} />
    </SidePanel>
  );
}

export function EditProjectPanel({ detail, people }: { detail: ProjectDetail; people: readonly Named[] }) {
  return (
    <SidePanel revision={detail.revision} label="Edit" title="Edit this project" description="Slippage moves the forecast. The baseline changes only through Re-baseline." action={updateProjectAction} submitLabel="Save">
      <Hidden name="id" value={detail.ref.id} />
      <TextField label="Name" name="name" required defaultValue={detail.ref.name} />
      <SelectField label="Owner" name="ownerId" options={optionsWithSaved(people, { id: detail.ownerId, name: detail.ownerName })} noneLabel="No owner yet" defaultValue={detail.ownerId} />
      <SelectField label="Status" name="status" required options={PROJECT_STATUS_OPTIONS} defaultValue={detail.ref.status} />
      <SelectField label="Priority" name="priority" required options={PRIORITY_OPTIONS} defaultValue={detail.priority} />
      <SelectField label="Strategic importance" name="strategicImportance" required options={IMPORTANCE_OPTIONS} defaultValue={detail.strategicImportance} />
      <CheckboxField label="Critical" name="isCritical" defaultChecked={detail.isCritical} />
      <TextArea label="Description" name="description" defaultValue={detail.description} />
      <TextArea label="Deliverables" name="deliverables" defaultValue={detail.deliverables} />
      <DateField label="Forecast start" name="forecastStartDate" defaultValue={detail.forecastStartDate} />
      <DateField label="Forecast completion" name="forecastEndDate" defaultValue={detail.forecastEndDate} />
      <DateField label="Actual start" name="actualStartDate" defaultValue={detail.actualStartDate} />
      <DateField label="Actual completion" name="actualEndDate" defaultValue={detail.actualEndDate} />
    </SidePanel>
  );
}

/** A date not set yet is committed; one already set changes only through Re-baseline. With one of each, both are offered. */
export function ProjectBaselinePanel({ detail }: { detail: ProjectDetail }) {
  const needsStart = detail.baselineStartDate === null;
  const needsEnd = detail.baselineEndDate === null;
  const committed = [...(needsEnd ? [] : [{ value: "end", label: "Target completion" }]), ...(needsStart ? [] : [{ value: "start", label: "Planned start" }])];
  return (
    <>
      {needsStart || needsEnd ? (
        <SidePanel label="Commit baseline" title="Commit the baseline" description="Once set, a baseline changes only through an explicit, logged re-baseline." action={commitProjectBaselineAction} submitLabel="Commit">
          <Hidden name="id" value={detail.ref.id} />
          {needsStart ? <DateField label="Planned start" name="startDate" /> : null}
          {needsEnd ? <DateField label="Target completion" name="endDate" /> : null}
        </SidePanel>
      ) : null}
      {committed.length > 0 ? (
        <SidePanel label="Re-baseline" title="Re-baseline this project" description="This changes what we said we'd do. It's logged with your reason, and the old date stays in the history. For ordinary slippage, move the forecast instead." action={rebaselineProjectAction} submitLabel="Re-baseline">
          <Hidden name="id" value={detail.ref.id} />
          <SelectField label="Which date" name="field" required defaultValue={committed[0]?.value} options={committed} />
          <DateField label="New baseline" name="newDate" required />
          <TextArea label="Why" name="reason" required />
        </SidePanel>
      ) : null}
    </>
  );
}

export function HealthPanel({ id, today }: { id: string; today: string }) {
  return (
    <SidePanel label="Set health" title="Set health" description="Your read of how this project is going." action={recordHealthAction} submitLabel="Record">
      <Hidden name="id" value={id} />
      <SelectField label="Health" name="rating" required options={HEALTH_OPTIONS} defaultValue="on_track" />
      <TextField label="One-line note" name="note" required />
      <DateField label="As of" name="signalOn" required defaultValue={today} />
    </SidePanel>
  );
}

export function RequirementPanel({ id, unitLabel }: { id: string; unitLabel: string }) {
  return (
    <SidePanel label="Set requirement" title="Set requirement" description="What this work needs, from today. The earlier figure stays on record." action={setRequirementAction} submitLabel="Save">
      <Hidden name="id" value={id} />
      <NumberField label={`Required (${unitLabel})`} name="value" required min={0} />
    </SidePanel>
  );
}

export function LinkObjectivePanel({ projectId, objectives }: { projectId: string; objectives: readonly Named[] }) {
  return (
    <SidePanel label="Link an objective" title="Link an objective" action={linkProjectAction} submitLabel="Link">
      <Hidden name="projectId" value={projectId} />
      <SelectField label="Objective" name="objectiveId" required options={asOptions(objectives)} noneLabel="Choose an objective" />
    </SidePanel>
  );
}
