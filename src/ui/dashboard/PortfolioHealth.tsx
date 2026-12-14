import Link from "next/link";
import { confidenceBandOf, healthBandOf, objectiveConfidenceMix, projectHealthMix, type ConfidenceBand, type HealthBand, type MixSegment } from "@/domain/dashboard-summary";
import type { PortfolioRow } from "@/domain/portfolio";
import { Badge, ToneIcon, type Tone } from "../Badge";
import { formatMeasure } from "../format";
import { CONFIDENCE_LABELS, HEALTH_LABELS, STATUS_LABELS } from "../labels";
import { WorkTypeMark } from "../Marks";
import { scheduleText } from "../PortfolioTable";
import { CONFIDENCE_TONES, HEALTH_TONES } from "../progress-badges";
import styles from "./PortfolioHealth.module.css";

function healthTone(band: HealthBand): Tone {
  return band === "not_rated" ? "neutral" : HEALTH_TONES[band];
}

function healthLabel(band: HealthBand): string {
  return band === "not_rated" ? "No health set" : HEALTH_LABELS[band];
}

function confidenceTone(band: ConfidenceBand): Tone {
  return band === "not_rated" ? "neutral" : CONFIDENCE_TONES[band];
}

function confidenceLabel(band: ConfidenceBand): string {
  return band === "not_rated" ? "No confidence set" : CONFIDENCE_LABELS[band];
}

/** The group's mix as counts, each with its tone's shape, so the split reads before any card does. */
function Mix<Band extends string>({ label, segments, toneOf, labelOf }: { label: string; segments: readonly MixSegment<Band>[]; toneOf: (band: Band) => Tone; labelOf: (band: Band) => string }) {
  if (segments.length === 0) return null;
  return (
    <ul className={styles.mix} aria-label={label}>
      {segments.map((segment) => (
        <li key={segment.band} className={`${styles.mixItem} ${styles[toneOf(segment.band)]}`}>
          <ToneIcon tone={toneOf(segment.band)} size={12} />
          <span className={styles.mixCount}>{segment.count}</span>
          <span>{labelOf(segment.band)}</span>
        </li>
      ))}
    </ul>
  );
}

function hrefOf(row: PortfolioRow): string {
  return `/${row.kind === "objective" ? "objectives" : "projects"}/${row.id}`;
}

/** The one figure that says how an item is doing: a project's schedule, or an objective's furthest criterion. */
function Measure({ row }: { row: PortfolioRow }) {
  if (row.progress.kind === "project") return <span>{scheduleText(row.progress.schedule)}</span>;
  const criterion = row.progress.progress.furthestFromTarget;
  if (criterion === null) return <span>No criterion measured</span>;
  const filled = Math.max(0, Math.min(1, criterion.fraction ?? 0)) * 100;
  return (
    <span className={styles.criterion}>
      <span className={styles.meter} aria-hidden="true">
        <span className={styles.meterFill} style={{ width: `${filled}%` }} />
      </span>
      <span className={styles.criterionText}>
        {criterion.metric}: {formatMeasure(criterion.currentValue, criterion.unit)} of {formatMeasure(criterion.targetValue, criterion.unit)}
      </span>
    </span>
  );
}

function Card({ row }: { row: PortfolioRow }) {
  const tone = row.kind === "project" ? healthTone(healthBandOf(row)) : confidenceTone(confidenceBandOf(row));
  const label = row.kind === "project" ? healthLabel(healthBandOf(row)) : confidenceLabel(confidenceBandOf(row));
  return (
    <li className={`${styles.card} ${styles[tone]}`}>
      <div className={styles.cardHead}>
        <Link href={hrefOf(row)} className={styles.name}>
          {row.name}
        </Link>
        <Badge tone={tone}>{label}</Badge>
      </div>
      <div className={styles.cardBody}>
        <span className={styles.owner}>{row.ownerName ?? "No owner"}</span>
        <Measure row={row} />
        {row.status === "blocked" ? <Badge tone="danger">{STATUS_LABELS.blocked}</Badge> : null}
        {row.resources.isUnderResourced ? <Badge tone="warn">Under-resourced</Badge> : null}
        {row.isStale ? <Badge tone="warn">Stale</Badge> : null}
      </div>
    </li>
  );
}

function Group({ kind, title, rows, href, mix }: { kind: "objective" | "project"; title: string; rows: readonly PortfolioRow[]; href: string; mix: React.ReactNode }) {
  const id = `portfolio-${kind}s`;
  return (
    <section aria-labelledby={id} className={styles.group}>
      <div className={styles.groupHead}>
        <h3 id={id} className={styles.groupTitle}>
          <WorkTypeMark kind={kind} /> {title} <span className={styles.groupCount}>{rows.length}</span>
        </h3>
        <Link href={href} className={styles.more}>
          Full table
        </Link>
      </div>
      {mix}
      {rows.length > 0 ? (
        <ul className={styles.cards}>
          {rows.map((row) => (
            <Card key={row.id} row={row} />
          ))}
        </ul>
      ) : (
        <p className={styles.nothing}>No current {title.toLowerCase()}.</p>
      )}
    </section>
  );
}

/** Objectives and projects side by side, most important first, each card coloured, shaped and named by its latest signal. */
export function PortfolioHealth({ objectives, projects }: { objectives: readonly PortfolioRow[]; projects: readonly PortfolioRow[] }) {
  return (
    <div className={styles.columns}>
      <Group
        kind="objective"
        title="Objectives"
        rows={objectives}
        href="/objectives"
        mix={<Mix label="Objectives by confidence" segments={objectiveConfidenceMix(objectives)} toneOf={confidenceTone} labelOf={confidenceLabel} />}
      />
      <Group
        kind="project"
        title="Projects"
        rows={projects}
        href="/projects"
        mix={<Mix label="Projects by health" segments={projectHealthMix(projects)} toneOf={healthTone} labelOf={healthLabel} />}
      />
    </div>
  );
}
