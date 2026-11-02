const LOCAL_HOSTNAMES = new Set(["127.0.0.1", "localhost", "[::1]"]);

/**
 * True if a Host header names this machine. Binding to 127.0.0.1 doesn't stop a malicious web page using
 * DNS rebinding to reach the app through its own domain, but the Host header gives that away.
 */
export function isLocalHostHeader(host: string | null): boolean {
  if (host === null) return false;
  const hostname = host.replace(/:\d+$/, "").toLowerCase();
  return LOCAL_HOSTNAMES.has(hostname);
}
