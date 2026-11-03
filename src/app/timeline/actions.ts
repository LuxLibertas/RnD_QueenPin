"use server";

import { z } from "zod";
import { DEPENDENCY_TYPES } from "@/domain/vocabulary";
import { fields, runAction } from "@/server/action-helpers";
import { DomainError } from "@/server/services/context";
import { createDependency, removeDependency, type DependencyEnd } from "@/server/services/register";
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
