import Link from "next/link";
import { PageHeader } from "./PageHeader";
import styles from "./SectionPlaceholder.module.css";

export interface PlaceholderFact {
  label: string;
  value: number;
}

interface SectionPlaceholderProps {
  title: string;
  purpose: string;
  /** The delivery phase that builds this screen. */
  phase: number;
  facts: PlaceholderFact[];
}

export function EmptyPortfolio() {
  return (
    <div className={styles.empty}>
      <h2>Nothing here yet</h2>
      <p>
        You can explore with demo data by running <code>npm run seed</code>, or bring your own with an export on the{" "}
        <Link href="/settings">Settings</Link> page.
      </p>
    </div>
  );
}

/** Stands in until a section's screen is built, and shows what the database already holds for it. */
export function SectionPlaceholder({ title, purpose, phase, facts }: SectionPlaceholderProps) {
  const hasData = facts.some((fact) => fact.value > 0);

  return (
    <>
      <PageHeader title={title} intro={purpose} />
      <p className={styles.phase}>This screen arrives in Phase {phase}.</p>
      {hasData ? (
        <dl className={styles.facts}>
          {facts.map((fact) => (
            <div key={fact.label} className={styles.fact}>
              <dt>{fact.label}</dt>
              <dd>{fact.value}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <EmptyPortfolio />
      )}
    </>
  );
}
