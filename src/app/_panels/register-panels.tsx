import { archiveRiskAction, closeRiskAction, createRiskAction, recordLogDecisionAction, updateRiskAction } from "@/app/risks-decisions/actions";
import { ArchivePanel } from "@/app/_panels/shared-panels";
import { DECISION_CATEGORIES, RISK_STATUSES } from "@/domain/vocabulary";
import type { DecisionEntry, Named, WorkItemRef } from "@/server/queries/details";
import type { RiskRegisterRow } from "@/server/queries/register";
import { DateField, Hidden, SelectField, TextArea, TextField } from "@/ui/forms/Fields";
import { optionsWithSaved } from "@/ui/forms/options";
import { SidePanel } from "@/ui/forms/SidePanel";
import { DECISION_CATEGORY_LABELS, RISK_STATUS_LABELS } from "@/ui/labels";

function asOptions(rows: readonly Named[]) {
  return rows.map((row) => ({ value: row.id, label: row.name }));
}

const RATINGS = [
  { value: "1", label: "1 (lowest)" },
  { value: "2", label: "2" },
  { value: "3", label: "3" },
  { value: "4", label: "4" },
  { value: "5", label: "5 (highest)" },
];

function RiskFields({ people, risk }: { people: readonly Named[]; risk?: RiskRegisterRow }) {
  return (
    <>
      <TextArea label="Description" name="description" required defaultValue={risk?.description} />
      <SelectField label="Probability" name="probability" required options={RATINGS} defaultValue={String(risk?.probability ?? 3)} />
      <SelectField label="Impact" name="impact" required options={RATINGS} defaultValue={String(risk?.impact ?? 3)} />
      <SelectField label="Owner" name="ownerId" options={optionsWithSaved(people, risk ? { id: risk.ownerId, name: risk.ownerName } : null)} noneLabel="No owner yet" defaultValue={risk?.ownerId} />
      <TextArea label="Mitigation" name="mitigation" defaultValue={risk?.mitigation} />
      <DateField label="Review date" name="reviewDate" defaultValue={risk?.reviewDate} />
    </>
  );
}

export function NewRiskPanel({ people, workItems }: { people: readonly Named[]; workItems: readonly WorkItemRef[] }) {
  return (
    <SidePanel label="Add a risk" variant="primary" title="Add a risk" action={createRiskAction} submitLabel="Add">
      <SelectField label="Work it affects" name="workItemId" required options={asOptions(workItems)} />
      <RiskFields people={people} />
    </SidePanel>
  );
}

export function EditRiskPanel({ risk, people }: { risk: RiskRegisterRow; people: readonly Named[] }) {
  return (
    <SidePanel revision={risk.revision} label="Edit" variant="quiet" title="Edit this risk" action={updateRiskAction} submitLabel="Save">
      <Hidden name="id" value={risk.id} />
      <RiskFields people={people} risk={risk} />
      <SelectField label="Status" name="status" required options={RISK_STATUSES.map((value) => ({ value, label: RISK_STATUS_LABELS[value] }))} defaultValue={risk.status} />
    </SidePanel>
  );
}

export function CloseRiskPanel({ id }: { id: string }) {
  return (
    <SidePanel label="Close" variant="quiet" title="Close this risk" description="A closed risk stays on record and leaves the matrix. You can reopen it through Edit." action={closeRiskAction} submitLabel="Close risk">
      <Hidden name="id" value={id} />
      <TextArea label="Why" name="reason" required />
    </SidePanel>
  );
}

export function ArchiveRiskPanel({ id }: { id: string }) {
  return <ArchivePanel noun="risk" id={id} action={archiveRiskAction} variant="quiet" />;
}

function DecisionFields({ people, workItems, today, decision }: { people: readonly Named[]; workItems: readonly WorkItemRef[]; today: string; decision?: DecisionEntry }) {
  return (
    <>
      <TextField label="Decision" name="title" required defaultValue={decision?.title} />
      <SelectField label="Category" name="category" required options={DECISION_CATEGORIES.map((value) => ({ value, label: DECISION_CATEGORY_LABELS[value] }))} defaultValue={decision?.category ?? "approach"} />
      <SelectField label="Related work" name="workItemId" options={optionsWithSaved(workItems, decision?.workItem ?? null)} noneLabel="None: portfolio-wide" defaultValue={decision?.workItem?.id} />
      <TextArea label="Rationale" name="rationale" required defaultValue={decision?.rationale} />
      <SelectField label="Decided by" name="decidedById" options={optionsWithSaved(people, decision ? { id: decision.decidedById, name: decision.decidedBy } : null)} noneLabel="Not recorded" defaultValue={decision?.decidedById} />
      <DateField label="Decided on" name="decidedOn" required defaultValue={decision?.decidedOn ?? today} />
    </>
  );
}

export function NewDecisionPanel({ people, workItems, today }: { people: readonly Named[]; workItems: readonly WorkItemRef[]; today: string }) {
  return (
    <SidePanel label="Record a decision" variant="primary" title="Record a decision" description="For decisions that aren't at a gate. Decision records are permanent; you can correct one, and the original stays visible." action={recordLogDecisionAction} submitLabel="Record">
      <DecisionFields people={people} workItems={workItems} today={today} />
    </SidePanel>
  );
}

export function CorrectLogDecisionPanel({ decision, people, workItems, today }: { decision: DecisionEntry; people: readonly Named[]; workItems: readonly WorkItemRef[]; today: string }) {
  return (
    <SidePanel revision={decision.revision ?? undefined} label="Correct" variant="quiet" title="Correct this record" description="The original stays visible and is marked as corrected. Your correction becomes the record that counts." action={recordLogDecisionAction} submitLabel="Save correction">
      <Hidden name="supersedesId" value={decision.id} />
      <DecisionFields people={people} workItems={workItems} today={today} decision={decision} />
      <TextArea label="Why the correction" name="correctionReason" required />
    </SidePanel>
  );
}
