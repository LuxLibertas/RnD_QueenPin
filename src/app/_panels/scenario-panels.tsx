import { addScenarioMoveAction, createScenarioAction, discardScenarioAction, promoteScenarioAction, setScenarioPeriodAction } from "@/app/people/scenarios/actions";
import { capacityUnitLabel } from "@/app/_panels/person-panels";
import type { AppSettings } from "@/domain/settings";
import { DateField, Hidden, NumberField, SelectField, TextArea, TextField, type SelectOption } from "@/ui/forms/Fields";
import { SidePanel } from "@/ui/forms/SidePanel";

function DatesAndAmount({ today, settings, amountLabel, amountHint, min }: { today: string; settings: AppSettings; amountLabel: string; amountHint?: string; min: number }) {
  return (
    <>
      <DateField label="From" name="startDate" required defaultValue={today} />
      <DateField label="To" name="endDate" hint="Leave empty if it continues." />
      <NumberField label={`${amountLabel} (${capacityUnitLabel(settings.capacityDisplay)})`} name="value" required min={min} hint={amountHint} />
    </>
  );
}

export function NewScenarioPanel() {
  return (
    <SidePanel label="New scenario" variant="primary" title="New scenario" description="A what-if on top of the real plan. Nothing changes until you promote it." action={createScenarioAction} submitLabel="Create scenario">
      <TextField label="Name" name="name" required hint='Say what it tries, such as "Move Anika 20% to the DNA objective".' />
      <TextArea label="Why" name="description" />
    </SidePanel>
  );
}

export function ScenarioMovePanel({ scenarioId, people, work, today, settings }: { scenarioId: string; people: readonly SelectOption[]; work: readonly SelectOption[]; today: string; settings: AppSettings }) {
  return (
    <SidePanel label="Add a move" variant="primary" title="Move someone's time" description="Takes time off one work item and adds it to another, for the dates you give." action={addScenarioMoveAction} submitLabel="Add move">
      <Hidden name="scenarioId" value={scenarioId} />
      <SelectField label="Who moves" name="personId" required options={people} />
      <SelectField label="From" name="fromWorkItemId" required options={work} />
      <SelectField label="To" name="toWorkItemId" required options={work} />
      <DateField label="Starting" name="startDate" required defaultValue={today} />
      <DateField label="Until" name="endDate" hint="Leave empty if it continues." />
      <NumberField label={`Amount (${capacityUnitLabel(settings.capacityDisplay)})`} name="value" required min={0} />
    </SidePanel>
  );
}

export function ScenarioPeriodPanel({ scenarioId, people, work, today, settings }: { scenarioId: string; people: readonly SelectOption[]; work: readonly SelectOption[]; today: string; settings: AppSettings }) {
  return (
    <SidePanel label="Set an amount" title="Set an amount" description="Says exactly how much time someone has on a work item in this scenario, for the dates you give." action={setScenarioPeriodAction} submitLabel="Save">
      <Hidden name="scenarioId" value={scenarioId} />
      <SelectField label="Person" name="personId" required options={people} />
      <SelectField label="Work" name="workItemId" required options={work} />
      <DatesAndAmount today={today} settings={settings} amountLabel="Amount" amountHint="Zero takes them off this work in the scenario." min={0} />
    </SidePanel>
  );
}

export function PromoteScenarioPanel({ scenarioId, people, changes }: { scenarioId: string; people: readonly SelectOption[]; changes: readonly string[] }) {
  return (
    <SidePanel label="Promote to plan" variant="primary" title="Promote to the plan" description="This changes the real plan from today on, and can't be undone from here. The decision log records it." action={promoteScenarioAction} submitLabel="Promote">
      <Hidden name="scenarioId" value={scenarioId} />
      <ul>
        {changes.map((change) => (
          <li key={change}>{change}</li>
        ))}
      </ul>
      <TextArea label="Why" name="rationale" required hint="This becomes the decision's rationale." />
      <SelectField label="Decided by" name="decidedById" options={people} noneLabel="Not recorded" />
    </SidePanel>
  );
}

export function DiscardScenarioPanel({ scenarioId }: { scenarioId: string }) {
  return (
    <SidePanel label="Discard" variant="danger" title="Discard this scenario" description="The plan doesn't change. The scenario stays on record, and can't be reopened." action={discardScenarioAction} submitLabel="Discard">
      <Hidden name="scenarioId" value={scenarioId} />
      <TextArea label="Why" name="reason" />
    </SidePanel>
  );
}
