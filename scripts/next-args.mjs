// What run-next.mjs passes to Next.js. Next listens on every network unless told otherwise, and this app has no
// sign-in, so it is only ever served on this computer.
const LOCAL_ADDRESSES = new Set(["127.0.0.1", "localhost", "::1"]);
const SERVING_COMMANDS = new Set(["start", "dev"]);

/** Every value given for -H or --hostname, in any form Next accepts. */
function hostnamesIn(args) {
  return args.flatMap((arg, index) => {
    if (arg === "-H" || arg === "--hostname") return [args[index + 1] ?? ""];
    if (arg.startsWith("--hostname=")) return [arg.slice("--hostname=".length)];
    if (arg.startsWith("-H")) return [arg.slice(2)];
    return [];
  });
}

/** Refuses an address other computers could reach, and adds the local one if none is given. */
export function prepareNextArgs(args) {
  const hostnames = hostnamesIn(args);
  const refused = hostnames.find((hostname) => !LOCAL_ADDRESSES.has(hostname.toLowerCase()));
  if (refused !== undefined) {
    throw new Error(`R&D QueenPin only runs on this computer, so it can't be started on the address "${refused}". Leave out -H, or use 127.0.0.1.`);
  }
  const [command, ...rest] = args;
  if (!SERVING_COMMANDS.has(command)) return { args, env: {} };
  return {
    args: hostnames.length > 0 ? args : [command, "-H", "127.0.0.1", ...rest],
    // src/server/launch-check.ts looks for this when the server starts.
    env: { RND_LOCAL_LAUNCH: "1" },
  };
}
