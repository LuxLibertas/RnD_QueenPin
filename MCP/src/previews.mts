// Permanent changes waiting to be confirmed. They live in this process only: a restart forgets them, and so does a new
// session, so a confirmation can't outlast the conversation that asked for it.
import { randomBytes, randomUUID } from "node:crypto";
import type { Change } from "./changes.mts";

/** What a permanent change did, or would do. */
export interface Effect {
  /** Shown in the preview, and compared with what the change does when it's saved. It holds no new ids or times. */
  shown: Record<string, unknown>;
  /** What is saved in more detail than the preview shows. It's compared as well. */
  exactly?: unknown;
  /** The question for the person. It has to say enough to decide on without the conversation around it. */
  question: string;
  /** Known only once saved. */
  whenSaved: Record<string, unknown>;
}

const MOST_SHOWN = 1000;

/**
 * Text for the question, on one line and quoted, so that it can't pass for part of the question itself. A quote mark
 * inside it would seem to end it, and characters that can't be seen could break the line or turn the text around.
 */
export function quoted(text: string): string {
  const line = text.replace(/["“”„‟″＂«»]/g, "'").replace(/[\p{C}\p{Z}\s]+/gu, " ").trim();
  if (line === "") return "nothing";
  return line.length <= MOST_SHOWN ? `"${line}"` : `"${line.slice(0, MOST_SHOWN)}…" (cut short: ${line.length} characters in full)`;
}

export interface PermanentChange {
  work: (change: Change) => Promise<Effect>;
}

export interface Preview extends PermanentChange {
  /** What it did, to compare with. See fixedBy. */
  shown: string;
  /** Names the one question that was put to the person for this preview. Null until then. */
  askedAs: string | null;
}

type Entry = { state: "waiting"; preview: Preview } | { state: "saving" } | { state: "saved"; answer: Record<string, unknown> } | { state: "declined" };

const MOST_KEPT = 50;

export class Previews {
  readonly #entries = new Map<string, Entry>();

  add(change: PermanentChange, shown: string): string {
    const token = randomBytes(9).toString("base64url");
    this.#entries.set(token, { state: "waiting", preview: { ...change, shown, askedAs: null } });
    for (const oldest of this.#entries.keys()) {
      if (this.#entries.size <= MOST_KEPT) break;
      this.#entries.delete(oldest);
    }
    return token;
  }

  get(token: string): Entry | undefined {
    return this.#entries.get(token);
  }

  /** A fresh name each time, so an answer counts only for the question it was given to. */
  nameQuestion(preview: Preview): string {
    preview.askedAs = `approval-${randomUUID()}`;
    return preview.askedAs;
  }

  settle(token: string, entry: Entry): void {
    this.#entries.set(token, entry);
  }

  forget(token: string): void {
    this.#entries.delete(token);
  }
}
