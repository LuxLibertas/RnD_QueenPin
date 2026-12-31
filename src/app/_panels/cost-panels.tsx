import { removeCostRateAction, setCostRateAction } from "@/app/people/actions";
import { archiveCostLineAction, createCostLineAction, setBudgetAction, unarchiveCostLineAction, updateCostLineAction } from "@/app/timeline/finance-actions";
import { formatMoney, type WorkSpan } from "@/domain/finance";
import type { Currency } from "@/domain/vocabulary";
import { CostLineFields, type CostLineDraft } from "@/ui/finance/CostLineFields";
import { ActionButton } from "@/ui/forms/ActionButton";
import { Hidden, MONTH_FORMAT_HINT, MONTH_PATTERN, MONTH_PLACEHOLDER, TextArea } from "@/ui/forms/Fields";
import { SidePanel } from "@/ui/forms/SidePanel";
import forms from "@/ui/forms/forms.module.css";
import { ArchivePanel } from "./shared-panels";

export function AddCostLinePanel({ workItemId, span, currency }: { workItemId: string; span: WorkSpan; currency: Currency }) {
  return (
    <SidePanel label="Add a cost line" variant="primary" title="Add a cost line" description="Planned spend on anything but people. The forecast and the timeline update as soon as it's saved." action={createCostLineAction} submitLabel="Add">
      <Hidden name="workItemId" value={workItemId} />
      <CostLineFields span={span} currency={currency} />
    </SidePanel>
  );
}

export function EditCostLinePanel({ lineId, revision, draft, span, currency }: { lineId: string; revision: string; draft: CostLineDraft; span: WorkSpan; currency: Currency }) {
  return (
    <SidePanel revision={revision} label="Edit" ariaLabel={`Edit ${draft.name}`} title={`Edit "${draft.name}"`} description="A budget already set keeps the figures it froze." action={updateCostLineAction} submitLabel="Save">
      <Hidden name="lineId" value={lineId} />
      <CostLineFields initial={draft} span={span} currency={currency} />
    </SidePanel>
  );
}

export function ArchiveCostLinePanel({ lineId }: { lineId: string }) {
  return <ArchivePanel noun="cost line" id={lineId} action={archiveCostLineAction} variant="quiet" />;
}

export function UnarchiveCostLineButton({ lineId, name }: { lineId: string; name: string }) {
  return <ActionButton label="Bring back" ariaLabel={`Bring back ${name}`} action={unarchiveCostLineAction} values={{ id: lineId }} variant="quiet" />;
}

/**
 * Freezes today's forecast as the budget. The first needs no reason; a later one replaces the budget in force and
 * must say why, and the old one stays on record.
 */
export function SetBudgetPanel({ workItemId, hasBudget, forecastTotal, currency, caveats }: { workItemId: string; hasBudget: boolean; forecastTotal: number; currency: Currency; caveats: readonly string[] }) {
  return (
    <SidePanel
      label={hasBudget ? "Re-baseline the budget" : "Set the budget"}
      variant={hasBudget ? "secondary" : "primary"}
      title={hasBudget ? "Re-baseline the budget" : "Set the budget"}
      description={`Freezes today's forecast, ${formatMoney(forecastTotal, currency)} month by month, as the budget. Later changes to the plan show against it as variance.`}
      action={setBudgetAction}
      submitLabel={hasBudget ? "Re-baseline" : "Set budget"}
    >
      <Hidden name="workItemId" value={workItemId} />
      {caveats.length > 0 ? (
        <div className={forms.field}>
          <p className={forms.label}>Check first</p>
          <ul className={forms.hint}>
            {caveats.map((caveat) => (
              <li key={caveat}>{caveat}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {hasBudget ? <TextArea label="Why the budget is changing" name="reason" required hint="The budget it replaces stays on record." /> : <TextArea label="Note" name="reason" />}
    </SidePanel>
  );
}

export function CostRatePanel({ personId, personName, currency }: { personId: string; personName: string; currency: Currency }) {
  const symbol = formatMoney(0, currency).replace("0", "");
  return (
    <SidePanel
      label="Set monthly cost"
      title={`Monthly cost of ${personName}`}
      description="What one full-time month costs, fully loaded: salary, employer's costs and overheads. Their time on a piece of work costs this times their FTE on it. It applies from the month you choose until a later one."
      action={setCostRateAction}
      submitLabel="Save"
    >
      <Hidden name="id" value={personId} />
      <MonthInput label="From" name="effectiveFrom" />
      <div className={forms.field}>
        <label htmlFor="monthly-cost" className={forms.label}>
          Monthly cost at 1.0 FTE ({symbol})
        </label>
        <input id="monthly-cost" name="monthlyCost" inputMode="numeric" required className={forms.input} autoComplete="off" />
        <p className={forms.hint}>Whole units. For someone on 0.8 FTE, give the full-time figure: their bookings already say how much of it they work.</p>
      </div>
    </SidePanel>
  );
}

function MonthInput({ label, name }: { label: string; name: string }) {
  return (
    <div className={forms.field}>
      <label htmlFor={`month-${name}`} className={forms.label}>
        {label}
      </label>
      <input id={`month-${name}`} name={name} type="month" required placeholder={MONTH_PLACEHOLDER} pattern={MONTH_PATTERN} title={MONTH_FORMAT_HINT} aria-describedby={`month-${name}-hint`} className={forms.input} />
      <p id={`month-${name}-hint`} className={forms.hint}>
        {MONTH_FORMAT_HINT}
      </p>
    </div>
  );
}

export function RemoveCostRateButton({ rateId, label }: { rateId: string; label: string }) {
  return <ActionButton label="Remove" ariaLabel={`Remove ${label}`} action={removeCostRateAction} values={{ rateId }} variant="quiet" />;
}
