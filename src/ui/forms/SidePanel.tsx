"use client";

import { startTransition, useActionState, useEffect, useId, useRef, useState } from "react";
import { IDLE_RESULT, REVISION_FIELD, type ActionResult } from "@/ui/action-result";
import styles from "./forms.module.css";

export type FormAction = (previous: ActionResult, formData: FormData) => Promise<ActionResult>;

interface SidePanelProps {
  /** Text on the button that opens the panel. */
  label: string;
  /** What a screen reader hears instead, when many buttons on a page share the same short label. */
  ariaLabel?: string;
  title: string;
  description?: string;
  action: FormAction;
  submitLabel: string;
  variant?: "primary" | "secondary" | "danger" | "quiet";
  /** Opens straight away, for links such as the getting-started guide. */
  defaultOpen?: boolean;
  /** From `formRevision`, for a form that starts from stored values. The server refuses to save over a newer record. */
  revision?: string;
  children: React.ReactNode;
}

/** What the form was built from. Fixed while the panel is open, so the page refreshing behind it can't pass old values off as new. */
interface OpenedForm {
  version: number;
  revision: string | undefined;
  children: React.ReactNode;
}

/**
 * A quick edit beside the current page. Native dialog, so focus and Escape work without a library.
 * It submits through a transition rather than the form's action prop, because React resets a form after an
 * action, and a rejected form must keep what was typed.
 */
export function SidePanel({ label, ariaLabel, title, description, action, submitLabel, variant = "secondary", defaultOpen = false, revision, children }: SidePanelProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [result, formAction, isPending] = useActionState(action, IDLE_RESULT);
  const [isOpen, setIsOpen] = useState(defaultOpen);
  const [isResultShown, setIsResultShown] = useState(false);
  const [form, setForm] = useState<OpenedForm>({ version: 0, revision, children });

  /** What was typed before a Cancel is kept, unless the record has changed since. */
  function open() {
    setForm((last) => ({ version: last.revision === revision ? last.version : last.version + 1, revision, children }));
    setIsResultShown(false);
    setIsOpen(true);
    dialogRef.current?.showModal();
  }

  useEffect(() => {
    if (defaultOpen) dialogRef.current?.showModal();
  }, [defaultOpen]);

  useEffect(() => {
    if (result.status !== "success") return;
    dialogRef.current?.close();
    // A new version rebuilds the form from the saved values, ready for next time.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reacting to the action's result, which arrives from outside React.
    setForm((last) => ({ ...last, version: last.version + 1 }));
  }, [result]);

  return (
    <>
      <button type="button" className={styles[variant]} aria-label={ariaLabel} onClick={open}>
        {label}
      </button>
      <dialog ref={dialogRef} className={styles.panel} aria-labelledby={titleId} onClose={() => setIsOpen(false)}>
        <form
          key={form.version}
          className={styles.panelForm}
          onSubmit={(event) => {
            event.preventDefault();
            const formData = new FormData(event.currentTarget);
            if (form.revision !== undefined) formData.set(REVISION_FIELD, form.revision);
            setIsResultShown(true);
            startTransition(() => formAction(formData));
          }}
        >
          <div className={styles.panelHeader}>
            <h2 id={titleId}>{title}</h2>
            {description ? <p>{description}</p> : null}
          </div>
          <div className={styles.panelBody}>{isOpen ? form.children : children}</div>
          <div className={styles.panelFooter}>
            {result.status === "error" && isResultShown && !isPending ? (
              <p className={styles.formError} role="alert">
                <strong>Not saved:</strong> {result.message}
              </p>
            ) : null}
            <div className={styles.panelButtons}>
              <button type="button" className={styles.secondary} onClick={() => dialogRef.current?.close()}>
                Cancel
              </button>
              <button type="submit" className={styles.primary} disabled={isPending}>
                {isPending ? "Saving…" : submitLabel}
              </button>
            </div>
          </div>
        </form>
      </dialog>
    </>
  );
}
