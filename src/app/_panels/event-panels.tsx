import {
  addCriterionAction,
  commitGateAction,
  createGateAction,
  lockCriteriaAction,
  moveGateForecastAction,
  rebaselineGateAction,
  recordDecisionAction,
  resolveConditionAction,
  setGateMilestonesAction,
  updateGateAction,
} from "@/app/gates/actions";
import {
  commitMilestoneAction,
  completeMilestoneAction,
  createMilestoneAction,
  moveMilestoneForecastAction,
  rebaselineMilestoneAction,
  setMilestoneStatusAction,
  updateMilestoneAction,
} from "@/app/milestones/actions";
import type { GateDecisionRow, GateDetail, MilestoneDetail, Named } from "@/server/queries/details";
import { CheckboxField, CheckboxGroup, DateField, Hidden, SelectField, TextArea, TextField } from "@/ui/forms/Fields";
import { MILESTONE_STATUS_OPTIONS, optionsWithSaved, OUTCOME_OPTIONS } from "@/ui/forms/options";
import { SidePanel } from "@/ui/forms/SidePanel";

function asOptions(rows: readonly Named[]) {
  return rows.map((row) => ({ value: row.id, label: row.name }));
}

export function NewMilestonePanel({ workItemId, people }: { workItemId: string; people: readonly Named[] }) {
  return (
    <SidePanel label="Add a milestone" title="Add a milestone" action={createMilestoneAction} submitLabel="Add">
      <Hidden name="workItemId" value={workItemId} />
      <TextField label="Name" name="name" required />
      <TextArea label="Description" name="description" />
      <SelectField label="Owner" name="ownerId" options={asOptions(people)} noneLabel="No owner yet" />
      <DateField label="Baseline date" name="baselineDate" hint="Setting this commits the milestone. Leave it empty while it's tentative." />
      <DateField label="Forecast date" name="forecastDate" hint="Defaults to the baseline." />
      <CheckboxField label="Critical" name="isCritical" />
    </SidePanel>
  );
}

export function NewGatePanel({ workItemId, people, hypotheses = [] }: { workItemId: string; people: readonly Named[]; hypotheses?: readonly { id: string; statement: string }[] }) {
  return (
    <SidePanel label="Add a gate" title="Add a decision gate" action={createGateAction} submitLabel="Add">
      <Hidden name="workItemId" value={workItemId} />
      <TextField label="Name" name="name" required />
      <SelectField label="Decision owner" name="decisionOwnerId" options={asOptions(people)} noneLabel="No owner yet" />
      <DateField label="Decision date" name="baselineDate" />
      <TextArea label="Scientific question" name="scientificQuestion" />
      <TextArea label="Original hypothesis" name="originalHypothesis" />
      <TextArea label="Acceptance criteria" name="criteria" rows={4} hint="One per line. They lock when evidence collection begins, or when you lock them." />
      <TextArea label="Evidence required" name="evidenceRequired" />
      <TextArea label="Key uncertainties and risks" name="keyUncertainties" />
      {hypotheses.length > 0 ? <CheckboxGroup legend="Hypotheses this tests" name="hypothesisIds" options={hypotheses.map((row) => ({ value: row.id, label: row.statement }))} /> : null}
    </SidePanel>
  );
}

export function EditMilestonePanel({ milestone, people }: { milestone: MilestoneDetail; people: readonly Named[] }) {
  return (
    <SidePanel revision={milestone.revision} label="Edit" title="Edit this milestone" description="Dates have their own actions, so each change is logged for what it is." action={updateMilestoneAction} submitLabel="Save">
      <Hidden name="id" value={milestone.id} />
      <TextField label="Name" name="name" required defaultValue={milestone.name} />
      <TextArea label="Description" name="description" defaultValue={milestone.description} />
      <SelectField label="Owner" name="ownerId" options={optionsWithSaved(people, { id: milestone.ownerId, name: milestone.ownerName })} noneLabel="No owner yet" defaultValue={milestone.ownerId} />
      <CheckboxField label="Critical" name="isCritical" defaultChecked={milestone.isCritical} />
    </SidePanel>
  );
}

export function MoveForecastPanel({ id, revision, current, kind }: { id: string; revision: string; current: string | null; kind: "milestone" | "gate" }) {
  return (
    <SidePanel revision={revision}
      label={kind === "gate" ? "Move decision date" : "Move forecast"}
      variant="primary"
      title={kind === "gate" ? "Move the decision date" : "Move the forecast"}
      description="Day-to-day slippage. The baseline stays where it is, and the difference shows as variance."
      action={kind === "gate" ? moveGateForecastAction : moveMilestoneForecastAction}
      submitLabel="Move"
    >
      <Hidden name="id" value={id} />
      <DateField label="New date" name="forecastDate" required defaultValue={current} />
      <TextField label="Why" name="why" required />
    </SidePanel>
  );
}

export function CommitPanel({ id, revision, kind, suggested }: { id: string; revision: string; kind: "milestone" | "gate"; suggested: string | null }) {
  return (
    <SidePanel revision={revision}
      label="Commit"
      title={`Commit this ${kind}`}
      description="This sets the baseline. After that, it changes only through a logged re-baseline."
      action={kind === "gate" ? commitGateAction : commitMilestoneAction}
      submitLabel="Commit"
    >
      <Hidden name="id" value={id} />
      <DateField label="Baseline date" name="baselineDate" required defaultValue={suggested} />
    </SidePanel>
  );
}

export function RebaselinePanel({ id, kind }: { id: string; kind: "milestone" | "gate" }) {
  return (
    <SidePanel
      label="Re-baseline"
      title={`Re-baseline this ${kind}`}
      description="This changes what we said we'd do. It's logged with your reason, and the old date stays in the history. For ordinary slippage, move the forecast instead."
      action={kind === "gate" ? rebaselineGateAction : rebaselineMilestoneAction}
      submitLabel="Re-baseline"
    >
      <Hidden name="id" value={id} />
      <DateField label="New baseline" name="newDate" required />
      <TextArea label="Why" name="reason" required />
    </SidePanel>
  );
}

export function MilestoneStatusPanel({ milestone }: { milestone: MilestoneDetail }) {
  return (
    <SidePanel revision={milestone.revision} label="Change status" title="Change status" description="Delayed isn't set here. It's worked out from the dates." action={setMilestoneStatusAction} submitLabel="Save">
      <Hidden name="id" value={milestone.id} />
      <SelectField label="Status" name="status" required options={MILESTONE_STATUS_OPTIONS} defaultValue={milestone.status === "completed" ? "in_progress" : milestone.status} />
      <TextField label="Why" name="why" required />
    </SidePanel>
  );
}

export function CompleteMilestonePanel({ id, today }: { id: string; today: string }) {
  return (
    <SidePanel label="Complete" title="Complete this milestone" action={completeMilestoneAction} submitLabel="Complete">
      <Hidden name="id" value={id} />
      <DateField label="Completed on" name="actualDate" required defaultValue={today} />
    </SidePanel>
  );
}

export function EditGatePanel({ gate, people }: { gate: GateDetail; people: readonly Named[] }) {
  return (
    <SidePanel revision={gate.revision} label="Edit" title="Edit this gate" description="Acceptance criteria are changed separately, so that any change after the lock is marked." action={updateGateAction} submitLabel="Save">
      <Hidden name="id" value={gate.id} />
      <TextField label="Name" name="name" required defaultValue={gate.name} />
      <SelectField label="Decision owner" name="decisionOwnerId" options={optionsWithSaved(people, { id: gate.decisionOwnerId, name: gate.decisionOwnerName })} noneLabel="No owner yet" defaultValue={gate.decisionOwnerId} />
      <TextArea label="Scientific question" name="scientificQuestion" defaultValue={gate.scientificQuestion} />
      <TextArea label="Original hypothesis" name="originalHypothesis" defaultValue={gate.originalHypothesis} />
      <TextArea label="Evidence required" name="evidenceRequired" defaultValue={gate.evidenceRequired} />
      <TextArea label="Key uncertainties and risks" name="keyUncertainties" defaultValue={gate.keyUncertainties} />
      <TextArea label="Owner's recommendation" name="ownerRecommendation" defaultValue={gate.ownerRecommendation} />
    </SidePanel>
  );
}

export function AddCriterionPanel({ gateId, isLocked }: { gateId: string; isLocked: boolean }) {
  return (
    <SidePanel
      label={isLocked ? "Change criteria (post-hoc)" : "Add a criterion"}
      variant={isLocked ? "danger" : "secondary"}
      title={isLocked ? "Change criteria after the lock" : "Add a criterion"}
      description={isLocked ? "The criteria are locked. You can still change them, but this is recorded and permanently marked as post-hoc." : undefined}
      action={addCriterionAction}
      submitLabel="Save"
    >
      <Hidden name="id" value={gateId} />
      <TextArea label="Acceptance criterion" name="description" required />
      {isLocked ? <TextArea label="Why change it after the lock" name="postHocReason" required /> : null}
    </SidePanel>
  );
}

export function LockCriteriaPanel({ gateId }: { gateId: string }) {
  return (
    <SidePanel label="Lock criteria" title="Lock the acceptance criteria" description="This pre-registers them. Later changes stay possible, but each is recorded and marked as post-hoc. A lock can't be undone." action={lockCriteriaAction} submitLabel="Lock">
      <Hidden name="id" value={gateId} />
    </SidePanel>
  );
}

function DecisionFields({ people, today, decision, decidedById }: { people: readonly Named[]; today: string; decision?: GateDecisionRow; decidedById?: string | null }) {
  return (
    <>
      <SelectField label="Outcome" name="outcome" required options={OUTCOME_OPTIONS} defaultValue={decision?.outcome ?? "go"} />
      <TextArea label="Rationale" name="rationale" required rows={4} defaultValue={decision?.rationale} />
      <TextArea label="Conditions" name="conditions" hint="One per line. Only for a CONDITIONAL GO, which needs at least one. Each is tracked until met." />
      <TextArea label="Resources authorised for the next stage" name="resourcesAuthorised" defaultValue={decision?.resourcesAuthorised} />
      <DateField label="Next review" name="nextReviewDate" hint="A DEFER comes back to you on this date." defaultValue={decision?.nextReviewDate} />
      <SelectField label="Decided by" name="decidedById" options={optionsWithSaved(people, decision ? { id: decision.decidedById, name: decision.decidedBy } : null)} noneLabel="Not recorded" defaultValue={decision?.decidedById ?? decidedById} />
      <DateField label="Decided on" name="decidedOn" required defaultValue={decision?.decidedOn ?? today} />
    </>
  );
}

export function RecordDecisionPanel({ gateId, people, today, ownerId, isDecided }: { gateId: string; people: readonly Named[]; today: string; ownerId: string | null; isDecided: boolean }) {
  return (
    <SidePanel label={isDecided ? "Record another decision" : "Record decision"} variant={isDecided ? "secondary" : "primary"} title="Record a decision" description="Decision records are permanent. A DEFER can be followed by later decisions at this gate." action={recordDecisionAction} submitLabel="Record decision">
      <Hidden name="id" value={gateId} />
      <DecisionFields people={people} today={today} decidedById={ownerId} />
    </SidePanel>
  );
}

export function CorrectDecisionPanel({ gateId, decision, people, today }: { gateId: string; decision: GateDecisionRow; people: readonly Named[]; today: string }) {
  return (
    <SidePanel revision={decision.revision} label="Correct" variant="quiet" title="Correct this record" description="The original stays visible and is marked as corrected. Your correction becomes the record that counts." action={recordDecisionAction} submitLabel="Save correction">
      <Hidden name="id" value={gateId} />
      <Hidden name="supersedesId" value={decision.id} />
      <DecisionFields people={people} today={today} decision={decision} />
      <TextArea label="Why the correction" name="correctionReason" required />
    </SidePanel>
  );
}

export function ResolveConditionPanel({ conditionId, description, today }: { conditionId: string; description: string; today: string }) {
  return (
    <SidePanel label="Resolve" variant="quiet" title="Resolve this condition" description={description} action={resolveConditionAction} submitLabel="Save">
      <Hidden name="conditionId" value={conditionId} />
      <SelectField
        label="Result"
        name="status"
        required
        defaultValue="met"
        options={[
          { value: "met", label: "Met" },
          { value: "waived", label: "Waived" },
        ]}
      />
      <DateField label="On" name="resolvedOn" required defaultValue={today} />
      <TextField label="Note" name="note" />
    </SidePanel>
  );
}

export function LinkMilestonesPanel({ gate }: { gate: GateDetail }) {
  return (
    <SidePanel revision={gate.milestonesRevision} label="Link milestones" title="Link milestones" description="The milestones this decision depends on." action={setGateMilestonesAction} submitLabel="Save">
      <Hidden name="id" value={gate.id} />
      <CheckboxGroup legend="Milestones" name="milestoneIds" options={gate.siblingMilestones.map((row) => ({ value: row.id, label: row.isArchived ? `${row.name} (archived)` : row.name }))} selected={gate.milestones.map((row) => row.id)} />
    </SidePanel>
  );
}
