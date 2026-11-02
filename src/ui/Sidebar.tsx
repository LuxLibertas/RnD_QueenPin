"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Icon } from "./Icon";
import { SECTIONS } from "./sections";
import styles from "./Sidebar.module.css";

export function Sidebar() {
  const pathname = usePathname();

  return (
    <aside className={styles.sidebar}>
      <p className={styles.brand}>R&amp;D Portfolio</p>
      <nav aria-label="Main">
        <ul className={styles.list}>
          {SECTIONS.map((section) => {
            const isCurrent = section.href === "/" ? pathname === "/" : pathname.startsWith(section.href);
            return (
              <li key={section.href}>
                <Link href={section.href} className={styles.link} aria-current={isCurrent ? "page" : undefined}>
                  <Icon name={section.icon} />
                  {section.label}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </aside>
  );
}
