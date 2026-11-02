import Link from "next/link";
import styles from "./GettingStarted.module.css";

interface Step {
  label: string;
  why: string;
  href: string;
  isDone: boolean;
}

/** A new install's next three moves. Each ticks off from real data, so it can't drift from what's been done. */
export function GettingStarted({ hasPerson, hasObjective, hasAllocation }: { hasPerson: boolean; hasObjective: boolean; hasAllocation: boolean }) {
  const steps: Step[] = [
    { label: "Add your first person", why: "People hold capacity, and own objectives and gates.", href: "/people?new=1", isDone: hasPerson },
    { label: "Create your first objective", why: "An outcome you're pursuing. It doesn't need a project.", href: "/objectives?new=1", isDone: hasObjective },
    { label: "Make your first allocation", why: "Who spends how much time on what, so you can see where capacity goes.", href: "/people/allocations", isDone: hasAllocation },
  ];

  return (
    <section className={styles.guide} aria-label="Getting started">
      <h2 className={styles.title}>Getting started</h2>
      <ol className={styles.steps}>
        {steps.map((step) => (
          <li key={step.label} className={styles.step}>
            <span className={styles.state}>{step.isDone ? "Done" : "To do"}</span>
            <div>
              {step.isDone ? <span className={styles.done}>{step.label}</span> : <Link href={step.href}>{step.label}</Link>}
              <div className={styles.why}>{step.why}</div>
            </div>
          </li>
        ))}
      </ol>
      <p className={styles.alternative}>
        Or explore with demo data by running <code>npm run seed</code>, or bring your own with an export on the <Link href="/settings">Settings</Link> page.
      </p>
    </section>
  );
}
