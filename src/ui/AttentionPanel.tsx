import Link from "next/link";
import type { AttentionGroups, AttentionItem, AttentionSubject } from "@/domain/attention";
import styles from "./AttentionPanel.module.css";
import { Badge } from "./Badge";
import { workItemHref } from "./detail/parts";
import { EventMark, WorkTypeMark } from "./Marks";

const VISIBLE_PER_GROUP = 3;

const GROUPS = [
  { key: "schedule", title: "Schedule" },
  { key: "resources", title: "Resources and people" },
  { key: "risks", title: "Risks" },
  { key: "freshness", title: "Freshness" },
] as const;

function hrefOf(subject: AttentionSubject): string {
  switch (subject.type) {
    case "milestone":
      return `/milestones/${subject.id}`;
    case "workItem":
      return workItemHref(subject);
    case "person":
      return `/people/${subject.id}`;
    case "risk":
      return `/risks-decisions#risk-${subject.id}`;
    case "skill":
      return "/people#single-points";
  }
}

function SubjectMark({ subject }: { subject: AttentionSubject }) {
  if (subject.type === "milestone") return <EventMark kind="milestone" />;
  if (subject.type === "workItem") return <WorkTypeMark kind={subject.kind} />;
  return null;
}

function Row({ item }: { item: AttentionItem }) {
  return (
    <li className={styles.item}>
      <div className={styles.head}>
        <div>
          <SubjectMark subject={item.subject} />{" "}
          <Link href={hrefOf(item.subject)} className={styles.title}>
            {item.title}
          </Link>
        </div>
        {item.severity === "act" ? <Badge tone="danger">Act</Badge> : <Badge tone="warn">Watch</Badge>}
      </div>
      {item.context ? <div className={styles.context}>in {item.context}</div> : null}
      <ul className={styles.reasons}>
        {item.reasons.map((reason) => (
          <li key={reason}>{reason}</li>
        ))}
      </ul>
    </li>
  );
}

function Group({ title, items }: { title: string; items: readonly AttentionItem[] }) {
  const rest = items.slice(VISIBLE_PER_GROUP);
  return (
    <section aria-label={title} className={styles.group}>
      <h3 className={styles.groupTitle}>
        {title} <span className={styles.count}>{items.length}</span>
      </h3>
      {items.length === 0 ? (
        <p className={styles.nothing}>Nothing flagged.</p>
      ) : (
        <ul className={styles.items}>
          {items.slice(0, VISIBLE_PER_GROUP).map((item) => (
            <Row key={item.key} item={item} />
          ))}
        </ul>
      )}
      {rest.length > 0 ? (
        <details className={styles.more}>
          <summary>Show all {items.length}</summary>
          <ul className={styles.items}>
            {rest.map((item) => (
              <Row key={item.key} item={item} />
            ))}
          </ul>
        </details>
      ) : null}
    </section>
  );
}

export function AttentionPanel({ attention }: { attention: AttentionGroups }) {
  return (
    <div className={styles.groups}>
      {GROUPS.map((group) => (
        <Group key={group.key} title={group.title} items={attention[group.key]} />
      ))}
    </div>
  );
}
