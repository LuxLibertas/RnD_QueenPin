import { describe, expect, it } from "vitest";
import { isLocalHostHeader } from "./local-host";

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
