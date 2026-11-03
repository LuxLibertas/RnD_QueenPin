"use server";

import { z } from "zod";
import { buildTimelineRows, refusalFor, type TimelineMove } from "@/domain/timeline";
import { DEPENDENCY_TYPES } from "@/domain/vocabulary";
import { fields, runAction } from "@/server/action-helpers";
import { getPortfolioSnapshot } from "@/server/queries/portfolio";
import { DomainError } from "@/server/services/context";
import { moveGateForecast } from "@/server/services/gates";
import { moveMilestoneForecast } from "@/server/services/milestones";
import { createDependency, removeDependency, type DependencyEnd } from "@/server/services/register";
import { moveProjectForecast, moveProjectForecastEnd } from "@/server/services/work-items";
import type { ActionResult } from "@/ui/action-result";

function parseEnd(value: string): DependencyEnd {
  const [kind, id] = value.split(":");
  if (id && kind === "workItem") return { workItemId: id };
  if (id && kind === "milestone") return { milestoneId: id };
  throw new DomainError("Choose what this depends on.");
}

export async function addDependencyAction(_previous: ActionResult, formData: FormData): Promise<ActionResult> {
  return runAction(
    z.object({
      self: z.string(),
      direction: z.enum(["waits_on", "holds_up"]),
      other: fields.requiredText("The other item"),
      type: z.enum(DEPENDENCY_TYPES),
      note: fields.text,
    }),
    formData,
    (input, { ctx }) => {
      const self = parseEnd(input.self);
      const other = parseEnd(input.other);
      createDependency(ctx, {
        type: input.type,
        blocker: input.direction === "waits_on" ? other : self,
        blocked: input.direction === "waits_on" ? self : other,
        note: input.note,
      });
      return { message: "Dependency added." };
    },
  );
}

export async function removeDependencyAction(_previous: ActionResult, formData: FormData): Promise<ActionResult> {
  return runAction(z.object({ id: z.string() }), formData, (input, { ctx }) => {
    removeDependency(ctx, input.id);
    return { message: "Dependency removed." };
  });
}

/** Saves a drag, or undoes one. Either way it's a forecast change with a line of history. */
export async function moveOnTimelineAction(_previous: ActionResult, formData: FormData): Promise<ActionResult> {
  return runAction(
    z.object({
      target: z.enum(["milestone", "gate", "project"]),
      id: z.string(),
      date: fields.optionalDate("The date"),
      start: fields.optionalDate("The start"),
      end: fields.optionalDate("The end"),
      isUndo: fields.checkbox,
    }),
    formData,
    (input, { ctx, today }) => {
      const move: TimelineMove | null =
        input.target === "project" ? (input.start !== null && input.end !== null ? { target: "project", id: input.id, start: input.start, end: input.end } : null) : input.date !== null ? { target: input.target, id: input.id, date: input.date } : null;
      if (move === null) throw new DomainError("A move needs a date.");

      const rows = buildTimelineRows(getPortfolioSnapshot(ctx.db), today);
      const refusal = refusalFor(rows, move);
      if (refusal !== null) throw new DomainError(refusal);

      const why = input.isUndo ? "Undone on the timeline" : "Moved on the timeline";
      if (move.target === "project") {
        const isEndOnly = move.start === rows.find((row) => row.id === move.id)?.barStart;
        if (isEndOnly) moveProjectForecastEnd(ctx, move.id, move.end, why);
        else moveProjectForecast(ctx, move.id, move.start, move.end, why);
      } else if (move.target === "milestone") {
        moveMilestoneForecast(ctx, move.id, move.date, why);
      } else {
        moveGateForecast(ctx, move.id, move.date, why);
      }
      return { message: input.isUndo ? "Move undone." : "Moved." };
    },
  );
}
