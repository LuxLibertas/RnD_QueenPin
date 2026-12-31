import {
  addHypothesisAction,
  createObjectiveAction,
  linkProjectAction,
  recordConfidenceAction,
  recordMeasurementAction,
  reviseObjectiveAction,
  setHypothesisStatusAction,
  updateObjectiveAction,
} from "@/app/objectives/actions";
import type { Named, ObjectiveDetail, ObjectiveVersionRow } from "@/server/queries/details";
import { CriteriaEditor } from "@/ui/forms/CriteriaEditor";
import { CheckboxField, CheckboxGroup, DateField, Hidden, NumberField, SelectField, TextArea, TextField } from "@/ui/forms/Fields";
import { CONFIDENCE_OPTIONS, HYPOTHESIS_STATUS_OPTIONS, IMPORTANCE_OPTIONS, OBJECTIVE_STATUS_OPTIONS, optionsWithSaved, PRIORITY_OPTIONS } from "@/ui/forms/options";
import { SidePanel } from "@/ui/forms/SidePanel";

function asOptions(rows: readonly Named[]) {
  return rows.map((row) => ({ value: row.id, label: row.name }));
}

export function NewObjectivePanel({ people, defaultOpen }: { people: readonly Named[]; defaultOpen?: boolean }) {
  return (
    <SidePanel label="New objective" variant="primary" title="New objective" description="An objective can stand alone, with no project." action={createObjectiveAction} submitLabel="Create objective" defaultOpen={defaultOpen}>
      <TextField label="Name" name="name" required />
      <SelectField label="Owner" name="ownerId" options={asOptions(people)} noneLabel="No owner yet" />
      <SelectField label="Status" name="status" required options={OBJECTIVE_STATUS_OPTIONS} defaultValue="active" />
      <SelectField label="Priority" name="priority" required options={PRIORITY_OPTIONS} defaultValue="medium" hint="How urgent it is." />
      <SelectField label="Strategic importance" name="strategicImportance" required options={IMPORTANCE_OPTIONS} defaultValue="medium" hint="How much it matters, which isn't the same as urgency." />
      <CheckboxField label="Critical" name="isCritical" />
      <TextArea label="Description" name="description" />
      <TextArea label="Rationale" name="rationale" hint="The scientific or business reason for pursuing this." />
      <TextArea label="Target outcome" name="targetOutcome" />
      <CriteriaEditor />
      <DateField label="Target date" name="targetDate" />
      <DateField label="Review date" name="reviewDate" />
    </SidePanel>
  );
}

export function EditObjectivePanel({ detail, people }: { detail: ObjectiveDetail; people: readonly Named[] }) {
  return (
    <SidePanel revision={detail.revision} label="Edit details" title="Edit details" description="Owner, priority, status and dates. To change the rationale, target or criteria, use Revise so a new version is kept." action={updateObjectiveAction} submitLabel="Save">
      <Hidden name="id" value={detail.ref.id} />
      <TextField label="Name" name="name" required defaultValue={detail.ref.name} />
      <SelectField label="Owner" name="ownerId" options={optionsWithSaved(people, { id: detail.ownerId, name: detail.ownerName })} noneLabel="No owner yet" defaultValue={detail.ownerId} />
      <SelectField label="Status" name="status" required options={OBJECTIVE_STATUS_OPTIONS} defaultValue={detail.ref.status} />
      <SelectField label="Priority" name="priority" required options={PRIORITY_OPTIONS} defaultValue={detail.priority} />
      <SelectField label="Strategic importance" name="strategicImportance" required options={IMPORTANCE_OPTIONS} defaultValue={detail.strategicImportance} />
      <CheckboxField label="Critical" name="isCritical" defaultChecked={detail.isCritical} />
      <DateField label="Target date" name="targetDate" defaultValue={detail.targetDate} />
      <DateField label="Review date" name="reviewDate" defaultValue={detail.reviewDate} />
    </SidePanel>
  );
}

export function ReviseObjectivePanel({ id, revision, current }: { id: string; revision: string; current: ObjectiveVersionRow | undefined }) {
  return (
    <SidePanel revision={revision}
      label="Revise"
      title="Revise this objective"
      description={`This saves a new version${current ? ` after version ${current.versionNo}` : ""}. Earlier versions stay, and gates and evidence keep the version they were set against, so moved goalposts stay visible.`}
      action={reviseObjectiveAction}
      submitLabel="Save new version"
    >
      <Hidden name="id" value={id} />
      <TextArea label="Description" name="description" defaultValue={current?.description} />
      <TextArea label="Rationale" name="rationale" defaultValue={current?.rationale} />
      <TextArea label="Target outcome" name="targetOutcome" defaultValue={current?.targetOutcome} />
      <CriteriaEditor initial={current?.criteria ?? []} />
      <TextArea label="Why it changed" name="reason" />
    </SidePanel>
  );
}

export function ConfidencePanel({ id, today }: { id: string; today: string }) {
  return (
    <SidePanel label="Set confidence" title="Set confidence" description="How likely is this outcome, given the evidence so far?" action={recordConfidenceAction} submitLabel="Record">
      <Hidden name="id" value={id} />
      <SelectField label="Confidence" name="rating" required options={CONFIDENCE_OPTIONS} defaultValue="medium" />
      <TextField label="One-line justification" name="note" required />
      <DateField label="As of" name="signalOn" required defaultValue={today} />
    </SidePanel>
  );
}

export function MeasurementPanel({ id, criteria, today }: { id: string; criteria: readonly { id: string; metric: string }[]; today: string }) {
  return (
    <SidePanel label="Record a value" title="Record a value" action={recordMeasurementAction} submitLabel="Record">
      <Hidden name="id" value={id} />
      <SelectField label="Criterion" name="criterionId" required options={criteria.map((criterion) => ({ value: criterion.id, label: criterion.metric }))} defaultValue={criteria[0]?.id} />
      <NumberField label="Value" name="value" required />
      <DateField label="Measured on" name="measuredOn" required defaultValue={today} />
      <TextField label="Note" name="note" />
    </SidePanel>
  );
}

export function HypothesisPanel({ id, projects }: { id: string; projects: readonly Named[] }) {
  return (
    <SidePanel label="Add a hypothesis" title="Add a hypothesis" description="A line of attack on this objective." action={addHypothesisAction} submitLabel="Add">
      <Hidden name="id" value={id} />
      <TextArea label="Statement" name="statement" required />
      <CheckboxGroup legend="Tested by" name="projectIds" options={asOptions(projects)} />
    </SidePanel>
  );
}

export function HypothesisStatusPanel({ hypothesisId, revision, statement, status }: { hypothesisId: string; revision: string; statement: string; status: string }) {
  return (
    <SidePanel revision={revision} label="Change status" variant="quiet" title="Change status" description={statement} action={setHypothesisStatusAction} submitLabel="Save">
      <Hidden name="hypothesisId" value={hypothesisId} />
      <SelectField label="Status" name="status" required options={HYPOTHESIS_STATUS_OPTIONS} defaultValue={status} />
      <TextArea label="Why" name="reason" required />
    </SidePanel>
  );
}

export function LinkProjectPanel({ objectiveId, projects }: { objectiveId: string; projects: readonly Named[] }) {
  return (
    <SidePanel label="Link a project" title="Link a project" action={linkProjectAction} submitLabel="Link">
      <Hidden name="objectiveId" value={objectiveId} />
      <SelectField label="Project" name="projectId" required options={asOptions(projects)} noneLabel="Choose a project" />
    </SidePanel>
  );
}
