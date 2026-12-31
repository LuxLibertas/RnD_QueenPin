import { describe, expect, it } from "vitest";
import { isLocalHostHeader, isLocalRequest } from "./local-host";

describe("isLocalHostHeader", () => {
  it.each(["127.0.0.1:3000", "localhost:3000", "LOCALHOST:3000", "[::1]:3000", "127.0.0.1", "localhost"])("accepts %s", (host) => {
    expect(isLocalHostHeader(host)).toBe(true);
  });

  it.each(["evil.example", "evil.example:3000", "localhost.evil.example", "127.0.0.1.evil.example:3000", "192.168.1.5:3000", ""])(
    "rejects %j",
    (host) => {
      expect(isLocalHostHeader(host)).toBe(false);
    },
  );

  it("rejects a missing header", () => {
    expect(isLocalHostHeader(null)).toBe(false);
  });
});

describe("isLocalRequest", () => {
  const request = (headers: Record<string, string>) => isLocalRequest(new Headers({ host: "127.0.0.1:3000", ...headers }));

  it("accepts a request with no forwarding headers", () => {
    expect(request({})).toBe(true);
  });

  // Next.js fills these in on every request, so refusing them outright would refuse everyone.
  it.each(["127.0.0.1", "::1", "::ffff:127.0.0.1"])("accepts what Next.js adds itself, from %s", (address) => {
    expect(request({ "x-forwarded-host": "127.0.0.1:3000", "x-forwarded-port": "3000", "x-forwarded-proto": "http", "x-forwarded-for": address })).toBe(true);
  });

  it.each([
    [{ host: "evil.example" }],
    [{ "x-forwarded-host": "queenpin.example" }],
    [{ "x-forwarded-host": "localhost:3000, queenpin.example" }],
    [{ "x-forwarded-for": "203.0.113.7" }],
    [{ "x-forwarded-for": "203.0.113.7, 127.0.0.1" }],
    [{ "x-forwarded-for": "127.0.0.1.evil.example" }],
    [{ "x-forwarded-for": "unknown" }],
    [{ forwarded: "for=127.0.0.1;host=localhost" }],
  ])("refuses %j", (headers) => {
    expect(request(headers)).toBe(false);
  });

  it("refuses a request that names no host", () => {
    expect(isLocalRequest(new Headers())).toBe(false);
  });
});
