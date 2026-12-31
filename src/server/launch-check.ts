/**
 * Why this server mustn't run, or null. Only `scripts/run-next.mjs` checks the address the server listens on, and
 * started any other way Next.js would listen on every network. The launcher leaves a mark in the environment.
 */
export function launchProblem(env: Readonly<Record<string, string | undefined>>): string | null {
  if (env.RND_LOCAL_LAUNCH === "1") return null;
  return "R&D QueenPin wasn't started, because it could have been open to other computers on the network. Start it with npm start, or with start.bat on Windows.";
}

/** Stops the server before it answers anything, if it wasn't started by the launcher. */
export function stopUnlessLaunchedLocally(): void {
  const problem = launchProblem(process.env);
  if (problem === null) return;
  console.error(problem);
  process.exit(1);
}
