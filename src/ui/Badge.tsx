import styles from "./Badge.module.css";

export type Tone = "ok" | "warn" | "danger" | "info" | "neutral";

// A shape for each tone, so status never depends on colour alone.
const SHAPES: Readonly<Record<Tone, React.ReactNode>> = {
  ok: <path d="M3 8.5 6.5 12 13 4.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />,
  warn: <path d="M8 2.5 14.5 13.5h-13z" fill="currentColor" />,
  danger: <path d="M4 4l8 8M12 4l-8 8" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />,
  info: <circle cx="8" cy="8" r="3.5" fill="currentColor" />,
  neutral: <circle cx="8" cy="8" r="3.5" fill="none" stroke="currentColor" strokeWidth="1.5" />,
};

export function Badge({ tone, children }: { tone: Tone; children: React.ReactNode }) {
  return (
    <span className={`${styles.badge} ${styles[tone]}`}>
      <svg viewBox="0 0 16 16" width="11" height="11" aria-hidden="true" focusable="false">
        {SHAPES[tone]}
      </svg>
      {children}
    </span>
  );
}
