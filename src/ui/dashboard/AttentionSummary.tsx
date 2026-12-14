import Link from "next/link";
import type { AttentionGroups, AttentionItem } from "@/domain/attention";
import { severityCounts } from "@/domain/dashboard-summary";
import { ATTENTION_GROUPS, attentionHref, SubjectMark } from "../AttentionPanel";
import { Badge, ToneIcon } from "../Badge";
import styles from "./AttentionSummary.module.css";

/** How many flags each group shows on the dashboard. The rest, with every reason, are on /attention. */
const PREVIEW_COUNT = 3;

function Item({ item }: { item: AttentionItem }) {
  const reason = item.reasons[0] ?? null;
  return (
    <li className={styles.item}>
      <div className={styles.head}>
        <span className={styles.title}>
          <SubjectMark subject={item.subject} /> <Link href={attentionHref(item.subject)}>{item.title}</Link>
        </span>
        {item.severity === "act" ? <Badge tone="danger">Act</Badge> : <Badge tone="warn">Watch</Badge>}
      </div>
      {reason === null ? null : (
        <div className={styles.reason} title={item.reasons.join("\n")}>
          {reason}
          {item.reasons.length > 1 ? <span className={styles.moreReasons}> (+{item.reasons.length - 1} more)</span> : null}
        </div>
      )}
    </li>
  );
}

function Tile({ groupKey, title, items }: { groupKey: string; title: string; items: readonly AttentionItem[] }) {
  const counts = severityCounts(items);
  return (
    <section aria-label={title} className={`${styles.tile} ${counts.act > 0 ? styles.hasAct : ""}`}>
      <h3 className={styles.tileTitle}>
        {title} <span className={styles.count}>{items.length}</span>
      </h3>
      {items.length === 0 ? (
        <p className={styles.nothing}>
          <ToneIcon tone="ok" size={12} /> Nothing flagged.
        </p>
      ) : (
        <>
          <p className={styles.split}>
            {counts.act > 0 ? (
              <span className={styles.act}>
                <ToneIcon tone="danger" size={10} /> {counts.act} to act on
              </span>
            ) : null}
            {counts.watch > 0 ? (
              <span className={styles.watch}>
                <ToneIcon tone="warn" size={10} /> {counts.watch} to watch
              </span>
            ) : null}
          </p>
          <ul className={styles.items}>
            {items.slice(0, PREVIEW_COUNT).map((item) => (
              <Item key={item.key} item={item} />
            ))}
          </ul>
          <Link href={`/attention#attention-${groupKey}`} className={styles.all}>
            {items.length > PREVIEW_COUNT ? `All ${items.length}, with reasons` : "Reasons in full"}
          </Link>
        </>
      )}
    </section>
  );
}

/** One tile per kind of flag: how many, how serious, and the worst few, each leading to the thing itself. */
export function AttentionSummary({ attention }: { attention: AttentionGroups }) {
  return (
    <div className={styles.tiles}>
      {ATTENTION_GROUPS.map((group) => (
        <Tile key={group.key} groupKey={group.key} title={group.title} items={attention[group.key]} />
      ))}
    </div>
  );
}
