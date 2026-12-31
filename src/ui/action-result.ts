export type ActionResult =
  | { status: "idle" }
  | { status: "success"; message: string }
  | { status: "error"; message: string };

export const IDLE_RESULT: ActionResult = { status: "idle" };

/** The form field carrying the revision of the record the form was opened on. */
export const REVISION_FIELD = "revision";
