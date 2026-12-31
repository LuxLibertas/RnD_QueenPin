// One call at a time. The app's code finds its connection through a single slot, and SQLite allows one writer anyway.
import { WorkspaceError } from "./workspace.mts";

let tail: Promise<unknown> = Promise.resolve();

/** For a call the user stopped, or whose AI app has gone. Nobody would see its answer, so it mustn't change anything. */
export function refuseIfStopped(signal: AbortSignal | undefined): void {
  if (signal?.aborted === true) throw new WorkspaceError("This call was stopped before it was made, so nothing was changed.");
}

/** SQLite holds up the whole process while it works or waits, so a stop sent meanwhile is still unread. This lets it in. */
async function readWaitingMessages(): Promise<void> {
  for (let turn = 0; turn < 2; turn++) await new Promise((resolve) => setImmediate(resolve));
}

export function inTurn<T>(work: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  const result = tail.then(async () => {
    await readWaitingMessages();
    refuseIfStopped(signal);
    return work();
  });
  tail = result.catch(() => undefined);
  return result;
}
