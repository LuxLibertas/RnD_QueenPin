import styles from "./Marks.module.css";

/** Objectives are rings and projects are squares, so the two read differently without colour. */
export function WorkTypeMark({ kind }: { kind: "objective" | "project" }) {
  return (
    <svg viewBox="0 0 14 14" width="13" height="13" className={styles[kind]} aria-label={kind === "objective" ? "Objective" : "Project"} role="img">
      {kind === "objective" ? (
        <circle cx="7" cy="7" r="5" fill="none" stroke="currentColor" strokeWidth="2.4" />
      ) : (
        <rect x="2" y="2" width="10" height="10" rx="1.5" fill="currentColor" />
      )}
    </svg>
  );
}

/** Gates are diamonds and milestones are dots, everywhere in the app (brief 6.7). */
export function EventMark({ kind }: { kind: "gate" | "milestone" }) {
  return (
    <svg viewBox="0 0 14 14" width="12" height="12" className={styles.event} aria-label={kind === "gate" ? "Gate" : "Milestone"} role="img">
      {kind === "gate" ? <path d="M7 1 13 7 7 13 1 7z" fill="currentColor" /> : <circle cx="7" cy="7" r="4.5" fill="currentColor" />}
    </svg>
  );
}
