import Link from "next/link";
import { runwayTodayPosition, type DecisionRunway as Runway, type RunwayMark } from "@/domain/dashboard-summary";
import { Badge } from "../Badge";
import { formatDate, pluralise } from "../format";
import { EventMark } from "../Marks";
import styles from "./DecisionRunway.module.css";

function percent(fraction: number): string {
  return `${(fraction * 100).toFixed(2)}%`;
}

function whenText(mark: RunwayMark): string {
  if (mark.offsetDays === null) return "No due date";
  if (mark.offsetDays < 0) return `${pluralise(-mark.offsetDays, "day")} overdue`;
  if (mark.offsetDays === 0) return "Today";
  return `In ${pluralise(mark.offsetDays, "day")}`;
}

/** The shared axis drawn once per row: the overdue zone, today's line, and this decision's diamond. */
function Track({ mark, today }: { mark: RunwayMark; today: number }) {
  return (
    <span className={styles.track} aria-hidden="true">
      {today > 0 ? <span className={styles.pastZone} style={{ width: percent(today) }} /> : null}
      <span className={styles.todayLine} style={{ left: percent(today) }} />
      {mark.position === null ? null : (
        <span className={`${styles.diamond} ${mark.decision.isOverdue ? styles.overdue : ""} ${mark.isClipped ? styles.clipped : ""}`} style={{ left: percent(mark.position) }} />
      )}
    </span>
  );
}

function Row({ mark, today }: { mark: RunwayMark; today: number }) {
  const { decision } = mark;
  return (
    <li className={styles.row}>
      <div className={styles.what}>
        <div className={styles.title}>
          <EventMark kind="gate" />
          <Link href={`/gates/${decision.gateId}`}>{decision.title}</Link>
          <span className={styles.parent}>in {decision.workItemName}</span>
        </div>
        <div className={styles.why} title={decision.why}>
          {decision.why}
        </div>
      </div>
      <Track mark={mark} today={today} />
      <div className={styles.when}>
        {decision.isOverdue ? <Badge tone="danger">Overdue</Badge> : null}
        <span className={styles.whenText}>{whenText(mark)}</span>
        {decision.date === null ? null : <span className={styles.date}>{formatDate(decision.date)}</span>}
      </div>
    </li>
  );
}

/** Decisions as diamonds on one time axis around today, in date order, each leading to its gate. */
export function DecisionRunway({ runway }: { runway: Runway }) {
  const today = runwayTodayPosition(runway.axis);
  return (
    <div className={styles.panel}>
      <div className={styles.axis} aria-hidden="true">
        <span />
        <span className={styles.axisTrack}>
          {/* The shaded zone left of today is the overdue side; each row says by how much. */}
          <span className={`${styles.axisToday} ${today === 0 ? styles.axisTodayAtStart : ""}`} style={{ left: percent(today) }}>
            Today
          </span>
          <span className={styles.axisEnd}>+{pluralise(runway.axis.aheadDays, "day")}</span>
        </span>
        <span />
      </div>
      <ol className={styles.rows}>
        {runway.marks.map((mark) => (
          <Row key={`${mark.decision.kind}-${mark.decision.gateId}-${mark.decision.title}`} mark={mark} today={today} />
        ))}
      </ol>
    </div>
  );
}
