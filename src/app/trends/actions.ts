"use server";

import { localCalendarDate } from "@/domain/calendar-date";
import { z } from "zod";
import { runAction } from "@/server/action-helpers";
import { getConnection } from "@/server/db/client";
import { createServiceContext } from "@/server/services/context";
import { takeSnapshot, takeSnapshotIfDue } from "@/server/services/trends";
import type { ActionResult } from "@/ui/action-result";

/** Doesn't go through runAction, because nothing on the page changes, so there's nothing to revalidate or report. */
export async function takeSnapshotIfDueAction(): Promise<void> {
  const { db, origin } = getConnection();
  takeSnapshotIfDue(createServiceContext(db, origin), localCalendarDate(new Date()));
}

export async function takeSnapshotAction(_previous: ActionResult, formData: FormData): Promise<ActionResult> {
  return runAction(z.object({}), formData, (_input, { ctx, today }) => {
    takeSnapshot(ctx, today);
    return { message: "Snapshot taken." };
  });
}
