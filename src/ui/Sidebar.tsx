"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { CommandPalette } from "./CommandPalette";
import { KeyboardShortcuts } from "./KeyboardShortcuts";
import { Icon } from "./Icon";
import { SECTIONS } from "./sections";
import styles from "./Sidebar.module.css";

// Which section a record's page belongs under, so the sidebar shows where you are.
const RECORD_SECTIONS: readonly (readonly [string, string])[] = [
  ["/milestones/", "/milestones-gates"],
  ["/gates/", "/milestones-gates"],
  ["/trends", "/"],
  ["/attention", "/"],
];

export function Sidebar() {
  const pathname = usePathname();
  const currentSection = RECORD_SECTIONS.find(([prefix]) => pathname.startsWith(prefix))?.[1] ?? pathname;

  return (
    <aside className={styles.sidebar}>
      <p className={styles.brand}>
        <svg viewBox="0 0 32 32" width="22" height="22" aria-hidden="true" focusable="false" className={styles.brandMark}>
          <path d="M16 4 28 16 16 28 4 16z" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinejoin="round" />
          <path d="M16 11 21 16 16 21 11 16z" fill="currentColor" />
        </svg>
        R&amp;D Portfolio
      </p>
      <CommandPalette />
      <nav aria-label="Main">
        <ul className={styles.list}>
          {SECTIONS.map((section) => {
            const isCurrent = section.href === "/" ? currentSection === "/" : currentSection.startsWith(section.href);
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
      <KeyboardShortcuts />
    </aside>
  );
}
