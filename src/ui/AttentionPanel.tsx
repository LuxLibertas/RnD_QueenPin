import Link from "next/link";
import type { AttentionGroup, AttentionGroups, AttentionItem, AttentionSubject } from "@/domain/attention";
import styles from "./AttentionPanel.module.css";
import { Badge } from "./Badge";
import { workItemHref } from "./detail/parts";
import { EventMark, WorkTypeMark } from "./Marks";

export const ATTENTION_GROUPS = [
  { key: "schedule", title: "Schedule" },
  { key: "resources", title: "Resources and people" },
  { key: "risks", title: "Risks" },
  { key: "freshness", title: "Freshness" },
] as const;

export function attentionHref(subject: AttentionSubject): string {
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

export function SubjectMark({ subject }: { subject: AttentionSubject }) {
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
          <Link href={attentionHref(item.subject)} className={styles.title}>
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

function Group({ groupKey, title, items }: { groupKey: AttentionGroup; title: string; items: readonly AttentionItem[] }) {
  return (
    <section aria-label={title} id={`attention-${groupKey}`} className={styles.group}>
      <h2 className={styles.groupTitle}>
        {title} <span className={styles.count}>{items.length}</span>
      </h2>
      {items.length === 0 ? (
        <p className={styles.nothing}>Nothing flagged.</p>
      ) : (
        <ul className={styles.items}>
          {items.map((item) => (
            <Row key={item.key} item={item} />
          ))}
        </ul>
      )}
    </section>
  );
}

/** Every flag with every reason. The dashboard shows a summary of the same groups and links here. */
export function AttentionPanel({ attention }: { attention: AttentionGroups }) {
  return (
    <div className={styles.groups}>
      {ATTENTION_GROUPS.map((group) => (
        <Group key={group.key} groupKey={group.key} title={group.title} items={attention[group.key]} />
      ))}
    </div>
  );
}
