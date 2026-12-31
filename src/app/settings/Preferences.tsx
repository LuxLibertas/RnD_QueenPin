import type { AppSettings } from "@/domain/settings";
import { Badge } from "@/ui/Badge";
import { NumberField, SelectField, TextField } from "@/ui/forms/Fields";
import { SidePanel } from "@/ui/forms/SidePanel";
import { HealthBadge, MilestoneStatusBadge, OutcomeBadge, StatusBadge } from "@/ui/progress-badges";
import { EventMark, WorkTypeMark } from "@/ui/Marks";
import { savePreferences } from "./actions";
import styles from "./settings.module.css";

const CURRENCY_LABELS: Readonly<Record<AppSettings["currency"], string>> = {
  GBP: "Pounds sterling (£)",
  EUR: "Euros (€)",
  USD: "US dollars ($)",
  CHF: "Swiss francs (CHF)",
};

const UNIT_LABELS: Readonly<Record<AppSettings["capacityDisplay"], string>> = {
  fte_percent: "FTE %",
  hours_per_week: "Hours per week",
};

export function Preferences({ settings, revision }: { settings: AppSettings; revision: string }) {
  const rows: readonly [string, string][] = [
    ["Capacity shown as", UNIT_LABELS[settings.capacityDisplay]],
    ["Standard working week", `${settings.standardHoursPerWeek} hours`],
    ["Milestones count as due within", `${settings.milestoneLookaheadDays} days`],
    ["Gates count as approaching within", `${settings.gateLookaheadDays} days`],
    ["Items go stale after", `${settings.staleAfterDays} days`],
    ["Utilisation is averaged over", `${settings.utilisationWindowDays} days`],
    ["Over capacity above", `${100 + settings.overAllocationTolerancePercent}%`],
    ["Too many priorities above", `${settings.maxSimultaneousPriorities} at once`],
    ["Critical risks score at least", String(settings.criticalRiskScore)],
    ["Decision congestion means", `${settings.hotspotMinEvents} or more within ${settings.hotspotWindowDays} days`],
    ["Planning looks ahead", `${settings.planningHorizonMonths} months`],
    ["Trend snapshots are taken every", `${settings.snapshotIntervalDays} days, when the app is opened`],
    ["Money is shown in", CURRENCY_LABELS[settings.currency]],
    ["Over budget means more than", `${settings.budgetTolerancePercent}% above it`],
    ["Backups are saved to", settings.backupDir ?? "The default folder, beside the database"],
    ["Automatic backups are taken", settings.autoBackupIntervalDays === 0 ? "Never (off)" : settings.autoBackupIntervalDays === 1 ? "Every day" : `Every ${settings.autoBackupIntervalDays} days`],
    ["Automatic backups kept", `The newest ${settings.autoBackupsKept}`],
  ];

  return (
    <>
      <section className={styles.card} aria-labelledby="preferences-title">
        <div className={styles.cardHeader}>
          <h2 id="preferences-title">Preferences and thresholds</h2>
          <SidePanel revision={revision} label="Edit" title="Preferences and thresholds" description="Every automatic flag in the app reads these. Stored capacity doesn't change, only how it's displayed." action={savePreferences} submitLabel="Save">
            <SelectField
              label="Show capacity as"
              name="capacityDisplay"
              required
              defaultValue={settings.capacityDisplay}
              options={[
                { value: "fte_percent", label: UNIT_LABELS.fte_percent },
                { value: "hours_per_week", label: UNIT_LABELS.hours_per_week },
              ]}
            />
            <NumberField label="Standard hours per week" name="standardHoursPerWeek" required min={1} defaultValue={settings.standardHoursPerWeek} />
            <NumberField label="Milestone look-ahead (days)" name="milestoneLookaheadDays" required min={0} step={1} defaultValue={settings.milestoneLookaheadDays} />
            <NumberField label="Gate look-ahead (days)" name="gateLookaheadDays" required min={0} step={1} defaultValue={settings.gateLookaheadDays} />
            <NumberField label="Stale after (days)" name="staleAfterDays" required min={1} step={1} defaultValue={settings.staleAfterDays} />
            <NumberField label="Utilisation window (days)" name="utilisationWindowDays" required min={1} step={1} defaultValue={settings.utilisationWindowDays} />
            <NumberField label="Over-allocation tolerance (%)" name="overAllocationTolerancePercent" required min={0} defaultValue={settings.overAllocationTolerancePercent} />
            <NumberField label="Maximum simultaneous priorities" name="maxSimultaneousPriorities" required min={1} step={1} defaultValue={settings.maxSimultaneousPriorities} />
            <NumberField label="Critical risk score (probability × impact)" name="criticalRiskScore" required min={1} max={25} step={1} defaultValue={settings.criticalRiskScore} />
            <NumberField label="Hotspot: at least this many gates or critical milestones" name="hotspotMinEvents" required min={2} step={1} defaultValue={settings.hotspotMinEvents} />
            <NumberField label="Hotspot: within this many days" name="hotspotWindowDays" required min={1} step={1} defaultValue={settings.hotspotWindowDays} />
            <NumberField label="Planning horizon (months)" name="planningHorizonMonths" required min={1} max={24} step={1} defaultValue={settings.planningHorizonMonths} />
            <NumberField label="Days between trend snapshots" name="snapshotIntervalDays" required min={1} step={1} defaultValue={settings.snapshotIntervalDays} />
            <SelectField
              label="Currency"
              name="currency"
              required
              hint="Relabels amounts. It doesn't convert them."
              defaultValue={settings.currency}
              options={Object.entries(CURRENCY_LABELS).map(([value, label]) => ({ value, label }))}
            />
            <NumberField label="Budget tolerance (%)" name="budgetTolerancePercent" required min={0} max={100} step={1} defaultValue={settings.budgetTolerancePercent} />
            <TextField label="Backup folder" name="backupDir" hint="Leave empty for the default folder beside the database." defaultValue={settings.backupDir} />
            <NumberField label="Days between automatic backups" name="autoBackupIntervalDays" required min={0} step={1} hint="0 turns automatic backups off." defaultValue={settings.autoBackupIntervalDays} />
            <NumberField label="Automatic backups to keep" name="autoBackupsKept" required min={1} step={1} hint="Older automatic backups are deleted. Manual backups and safety copies never are." defaultValue={settings.autoBackupsKept} />
          </SidePanel>
        </div>
        <dl className={styles.preferences}>
          {rows.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section className={styles.card} aria-labelledby="legend-title">
        <h2 id="legend-title">Legend</h2>
        <p className={styles.help}>Every status pairs its colour with a shape or a word, so nothing depends on colour alone.</p>
        <div className={styles.legend}>
          <span>
            <WorkTypeMark kind="objective" /> Objective
          </span>
          <span>
            <WorkTypeMark kind="project" /> Project
          </span>
          <span>
            <EventMark kind="gate" /> Gate
          </span>
          <span>
            <EventMark kind="milestone" /> Milestone
          </span>
          <StatusBadge status="active" />
          <StatusBadge status="blocked" />
          <StatusBadge status="completed" />
          <HealthBadge rating="on_track" />
          <HealthBadge rating="at_risk" />
          <HealthBadge rating="off_track" />
          <MilestoneStatusBadge status="in_progress" />
          <OutcomeBadge outcome="go" />
          <OutcomeBadge outcome="conditional_go" />
          <OutcomeBadge outcome="pivot" />
          <OutcomeBadge outcome="no_go" />
          <OutcomeBadge outcome="defer" />
          <Badge tone="danger">Overdue</Badge>
          <Badge tone="warn">Stale</Badge>
        </div>
      </section>
    </>
  );
}
