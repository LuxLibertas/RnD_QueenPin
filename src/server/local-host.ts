const LOCAL_HOSTNAMES = new Set(["127.0.0.1", "localhost", "[::1]"]);
const LOOPBACK_ADDRESS = /^(?:::1|(?:::ffff:)?127(?:\.\d{1,3}){3})$/i;

/**
 * True if a Host header names this machine. Binding to 127.0.0.1 doesn't stop a malicious web page using
 * DNS rebinding to reach the app through its own domain, but the Host header gives that away.
 */
export function isLocalHostHeader(host: string | null): boolean {
  if (host === null) return false;
  const hostname = host.replace(/:\d+$/, "").toLowerCase();
  return LOCAL_HOSTNAMES.has(hostname);
}

/**
 * True unless a request names another machine, or was passed on for one by a proxy or tunnel. Next.js fills in the
 * X-Forwarded headers itself with this machine's own values, so what counts is what they say. It never sets Forwarded.
 */
export function isLocalRequest(headers: Headers): boolean {
  if (!isLocalHostHeader(headers.get("host")) || headers.has("forwarded")) return false;
  const forwardedHost = headers.get("x-forwarded-host");
  if (forwardedHost !== null && !isLocalHostHeader(forwardedHost)) return false;
  const forwardedFor = headers.get("x-forwarded-for");
  return forwardedFor === null || forwardedFor.split(",").every((address) => LOOPBACK_ADDRESS.test(address.trim()));
}
