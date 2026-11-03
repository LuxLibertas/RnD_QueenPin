"use client";

import { startTransition, useActionState } from "react";
import { IDLE_RESULT } from "@/ui/action-result";
import type { FormAction } from "./SidePanel";
import styles from "./forms.module.css";

/** A one-click action with nothing to fill in, such as bringing something back from the archive. */
export function ActionButton({ label, ariaLabel, action, values, variant = "secondary" }: { label: string; ariaLabel?: string; action: FormAction; values: Readonly<Record<string, string>>; variant?: "primary" | "secondary" | "danger" | "quiet" }) {
  const [result, dispatch, isPending] = useActionState(action, IDLE_RESULT);
  return (
    <>
      <button
        type="button"
        className={styles[variant]}
        aria-label={ariaLabel}
        disabled={isPending}
        onClick={() => {
          const formData = new FormData();
          for (const [name, value] of Object.entries(values)) formData.set(name, value);
          startTransition(() => dispatch(formData));
        }}
      >
        {isPending ? "Working…" : label}
      </button>
      {result.status === "error" ? (
        <span className={styles.formError} role="alert">
          {result.message}
        </span>
      ) : null}
    </>
  );
}
