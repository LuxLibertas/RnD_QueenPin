import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { localCalendarDate, isCalendarDate, type CalendarDate } from "@/domain/calendar-date";
import { ftePercentToMfte, hoursPerWeekToMfte } from "@/domain/capacity";
import type { AppSettings } from "@/domain/settings";
import { getConnection } from "@/server/db/client";
import { getSettings } from "@/server/queries/settings";
import { isFormStale } from "@/server/revision";
import { createServiceContext, DomainError, type ServiceContext } from "@/server/services/context";
import { REVISION_FIELD, type ActionResult } from "@/ui/action-result";

export const fields = {
  requiredText: (label: string) => z.string().trim().min(1, `${label} is required.`),
  text: z.string().trim().default(""),
  /** An empty box or "None" option means null. */
  optionalId: z
    .string()
    .optional()
    .transform((value) => (value ? value : null)),
  optionalText: z
    .string()
    .optional()
    .transform((value) => (value?.trim() ? value.trim() : null)),
  checkbox: z
    .string()
    .optional()
    .transform((value) => value === "on"),
  date: (label: string) => z.string().refine(isCalendarDate, `${label} must be a real date.`),
  optionalDate: (label: string) =>
    z
      .string()
      .optional()
      .transform((value) => (value ? value : null))
      .refine((value) => value === null || isCalendarDate(value), `${label} must be a real date.`),
  /** Repeated form values, such as a group of checkboxes. None ticked means an empty list. */
  list: z
    .union([z.string(), z.array(z.string())])
    .optional()
    .transform((value) => (value === undefined ? [] : Array.isArray(value) ? value : [value])),
};

class StaleFormError extends DomainError {}

const STALE_FORM_MESSAGE = "This has changed since you opened it. Nothing was saved. Close this panel and open it again.";

function formToObject(formData: FormData): Record<string, string | string[]> {
  const values: Record<string, string | string[]> = {};
  for (const key of new Set(formData.keys())) {
    const all = formData.getAll(key).filter((value): value is string => typeof value === "string");
    if (all.length === 1) values[key] = all[0] as string;
    else if (all.length > 1) values[key] = all;
  }
  return values;
}

/** A trigger's message is written for people. Other constraints name internals, so they get a plain sentence. */
function rejectionMessage(error: unknown): string | null {
  if (error instanceof DomainError) return error.message;
  if (error instanceof Error && "code" in error && typeof error.code === "string") {
    if (error.code === "SQLITE_CONSTRAINT_TRIGGER") return error.message;
    if (error.code.startsWith("SQLITE_BUSY")) return "Another program is saving to the database at the moment. Nothing was saved. Try again in a few seconds.";
    if (error.code.startsWith("SQLITE_CONSTRAINT")) return "That breaks one of the data rules. Check that dates are in order and values are in range.";
  }
  return null;
}

export interface ActionContext {
  ctx: ServiceContext;
  today: CalendarDate;
  settings: AppSettings;
}

export interface ActionOutcome {
  message: string;
  /** Where to go next, such as a newly created record. */
  redirectTo?: string;
}

/**
 * The shape of every write: validate first, run the service, then turn an expected rejection into a message on the
 * page. Anything unexpected is a bug, so it carries on to the error page rather than being swallowed.
 *
 * A form that shows stored values sends the revision it was opened with. Checking it and saving are one transaction that
 * takes the write lock first, so no other program can save between the two (ADR 0015).
 */
export function runAction<Schema extends z.ZodType>(schema: Schema, formData: FormData, work: (input: z.output<Schema>, context: ActionContext) => ActionOutcome): ActionResult {
  const parsed = schema.safeParse(formToObject(formData));
  if (!parsed.success) {
    return { status: "error", message: parsed.error.issues.map((issue) => issue.message).join(" ") };
  }

  const { db, origin } = getConnection();
  const revision = formData.get(REVISION_FIELD);
  let outcome: ActionOutcome;
  try {
    outcome = db.transaction(
      (tx) => {
        if (revision !== null && isFormStale(tx, String(revision))) throw new StaleFormError(STALE_FORM_MESSAGE);
        return work(parsed.data, { ctx: createServiceContext(tx, origin), today: localCalendarDate(new Date()), settings: getSettings(tx) });
      },
      { behavior: "immediate" },
    );
  } catch (error) {
    const message = rejectionMessage(error);
    if (message === null) throw error;
    // The page behind the panel is out of date too, and the panel reopens from it.
    if (error instanceof StaleFormError) revalidatePath("/", "layout");
    return { status: "error", message };
  }

  revalidatePath("/", "layout");
  // redirect() works by throwing, so it stays outside the try above.
  if (outcome.redirectTo) redirect(outcome.redirectTo);
  return { status: "success", message: outcome.message };
}

/** Reads a capacity typed in the unit chosen in Settings. */
export function capacityToMfte(value: number, settings: AppSettings): number {
  return settings.capacityDisplay === "fte_percent" ? ftePercentToMfte(value) : hoursPerWeekToMfte(value, settings.standardHoursPerWeek);
}
