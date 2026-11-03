"use client";

import { startTransition, useActionState, useEffect, useId, useRef, useState } from "react";
import { IDLE_RESULT, type ActionResult } from "@/ui/action-result";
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
  children: React.ReactNode;
}

/**
 * A quick edit beside the current page. Native dialog, so focus and Escape work without a library.
 * It submits through a transition rather than the form's action prop, because React resets a form after an
 * action, and a rejected form must keep what was typed.
 */
export function SidePanel({ label, ariaLabel, title, description, action, submitLabel, variant = "secondary", defaultOpen = false, children }: SidePanelProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [result, formAction, isPending] = useActionState(action, IDLE_RESULT);
  const [formVersion, setFormVersion] = useState(0);

  useEffect(() => {
    if (defaultOpen) dialogRef.current?.showModal();
  }, [defaultOpen]);

  useEffect(() => {
    if (result.status !== "success") return;
    dialogRef.current?.close();
    // A new key rebuilds the form from the saved values, ready for next time.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reacting to the action's result, which arrives from outside React.
    setFormVersion((version) => version + 1);
  }, [result]);

  return (
    <>
      <button type="button" className={styles[variant]} aria-label={ariaLabel} onClick={() => dialogRef.current?.showModal()}>
        {label}
      </button>
      <dialog ref={dialogRef} className={styles.panel} aria-labelledby={titleId}>
        <form
          key={formVersion}
          className={styles.panelForm}
          onSubmit={(event) => {
            event.preventDefault();
            const formData = new FormData(event.currentTarget);
            startTransition(() => formAction(formData));
          }}
        >
          <div className={styles.panelHeader}>
            <h2 id={titleId}>{title}</h2>
            {description ? <p>{description}</p> : null}
          </div>
          <div className={styles.panelBody}>{children}</div>
          <div className={styles.panelFooter}>
            {result.status === "error" ? (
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
