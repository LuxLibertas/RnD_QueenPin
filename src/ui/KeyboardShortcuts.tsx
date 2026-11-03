"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { shortcutsAreOff } from "./keyboard";
import { SECTIONS } from "./sections";
import styles from "./KeyboardShortcuts.module.css";

const CHORD_WINDOW_MS = 1500;

/** "g" then a letter jumps to a section, and "?" lists everything. "/" for search lives with the search box. */
export function KeyboardShortcuts() {
  const router = useRouter();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const chordUntil = useRef(0);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (shortcutsAreOff(event)) return;
      if (event.key === "?") {
        event.preventDefault();
        dialogRef.current?.showModal();
        return;
      }
      if (Date.now() < chordUntil.current) {
        chordUntil.current = 0;
        const section = SECTIONS.find((candidate) => candidate.shortcut === event.key.toLowerCase());
        if (section) {
          event.preventDefault();
          router.push(section.href);
        }
        return;
      }
      if (event.key.toLowerCase() === "g") chordUntil.current = Date.now() + CHORD_WINDOW_MS;
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [router]);

  return (
    <>
      <button type="button" className={styles.trigger} onClick={() => dialogRef.current?.showModal()}>
        Keyboard shortcuts <kbd className={styles.kbd}>?</kbd>
      </button>
      <dialog ref={dialogRef} className={styles.dialog} aria-label="Keyboard shortcuts">
        <h2 className={styles.title}>Keyboard shortcuts</h2>
        <dl className={styles.list}>
          <div>
            <dt>
              <kbd>/</kbd> or <kbd>Ctrl K</kbd>
            </dt>
            <dd>Search</dd>
          </div>
          <div>
            <dt>
              <kbd>?</kbd>
            </dt>
            <dd>This list</dd>
          </div>
          {SECTIONS.map((section) => (
            <div key={section.href}>
              <dt>
                <kbd>g</kbd> then <kbd>{section.shortcut}</kbd>
              </dt>
              <dd>{section.label}</dd>
            </div>
          ))}
        </dl>
        <p className={styles.note}>They don&apos;t fire while you&apos;re typing in a field. Timeline markers and bars drag with a pointer; every marker is also a link to a page that moves it from the keyboard.</p>
        <form method="dialog">
          <button type="submit" className={styles.close}>
            Close
          </button>
        </form>
      </dialog>
    </>
  );
}
