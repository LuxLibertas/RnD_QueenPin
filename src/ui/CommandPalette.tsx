"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { searchEntries, type SearchEntry } from "@/domain/search";
import { shortcutsAreOff } from "./keyboard";
import { SECTIONS } from "./sections";
import styles from "./CommandPalette.module.css";

const SECTION_ENTRIES: readonly SearchEntry[] = SECTIONS.map((section) => ({ type: "Section", name: section.label, href: section.href, isArchived: false }));

/** Ctrl+K or / jumps to any record, archived ones included. The index is fetched on opening, so it's never stale. */
export function CommandPalette() {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const listId = useId();
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState<readonly SearchEntry[]>(SECTION_ENTRIES);
  const [active, setActive] = useState(0);
  const [loadFailed, setLoadFailed] = useState(false);

  const results = useMemo(() => searchEntries(index, query), [index, query]);

  function open() {
    setQuery("");
    setActive(0);
    setLoadFailed(false);
    dialogRef.current?.showModal();
    inputRef.current?.focus();
    fetch("/api/search")
      .then((response) => {
        if (!response.ok) throw new Error(`Search index returned ${response.status}`);
        return response.json() as Promise<SearchEntry[]>;
      })
      .then((entries) => setIndex([...SECTION_ENTRIES, ...entries]))
      .catch(() => setLoadFailed(true));
  }

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        if (dialogRef.current?.open) dialogRef.current.close();
        else open();
      } else if (event.key === "/" && !shortcutsAreOff(event)) {
        event.preventDefault();
        open();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  function go(entry: SearchEntry) {
    dialogRef.current?.close();
    router.push(entry.href);
  }

  return (
    <>
      <button type="button" className={styles.trigger} onClick={open}>
        <span>Search</span>
        <kbd className={styles.kbd}>Ctrl K</kbd>
      </button>
      <dialog ref={dialogRef} className={styles.dialog} aria-label="Search">
        <input
          ref={inputRef}
          className={styles.input}
          value={query}
          placeholder="Jump to anything"
          role="combobox"
          aria-label="Search for a record or section"
          aria-expanded={results.length > 0}
          aria-controls={listId}
          aria-activedescendant={results[active] ? `${listId}-${active}` : undefined}
          autoComplete="off"
          onChange={(event) => {
            setQuery(event.target.value);
            setActive(0);
          }}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown") {
              event.preventDefault();
              setActive((current) => Math.min(current + 1, results.length - 1));
            } else if (event.key === "ArrowUp") {
              event.preventDefault();
              setActive((current) => Math.max(current - 1, 0));
            } else if (event.key === "Enter") {
              event.preventDefault();
              const entry = results[active];
              if (entry) go(entry);
            }
          }}
        />
        <ul id={listId} role="listbox" aria-label="Results" className={styles.list}>
          {results.map((entry, position) => (
            <li
              key={`${entry.type}-${entry.href}`}
              id={`${listId}-${position}`}
              role="option"
              aria-selected={position === active}
              className={styles.option}
              onMouseEnter={() => setActive(position)}
              onClick={() => go(entry)}
            >
              <span>{entry.name}</span>
              <span className={styles.type}>
                {entry.type}
                {entry.isArchived ? ", archived" : ""}
              </span>
            </li>
          ))}
        </ul>
        {results.length === 0 ? <p className={styles.note}>Nothing matches that.</p> : null}
        {loadFailed ? (
          <p className={styles.note} role="alert">
            Records couldn&apos;t be loaded, so only the sections are listed.
          </p>
        ) : null}
      </dialog>
    </>
  );
}
