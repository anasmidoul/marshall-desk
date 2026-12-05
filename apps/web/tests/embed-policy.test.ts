import { afterEach, describe, expect, it, vi } from "vitest";

import { embedPolicy, SELF_ONLY } from "@/server/embed-csp";
import { frameAncestors, isAllowedEmbedOrigin } from "@/server/embed-policy";

describe("frameAncestors", () => {
  it("always allows the app itself and localhost on any port", () => {
    expect(frameAncestors([])).toBe(
      "frame-ancestors 'self' http://localhost:* https://localhost:*",
    );
  });

  it("allows each allowed hostname over https only", () => {
    expect(frameAncestors(["example.com", "shop.example.co.uk"])).toBe(
      "frame-ancestors 'self' http://localhost:* https://localhost:* https://example.com https://shop.example.co.uk",
    );
  });

  it.each([
    "example.com; script-src *",
    "example.com 'unsafe-inline'",
    "*",
    "https://example.com",
    "Example.com",
    "",
    "a".repeat(254),
  ])("drops the unsafe hostname %j", (unsafe) => {
    expect(frameAncestors([unsafe, "example.com"])).toBe(
      "frame-ancestors 'self' http://localhost:* https://localhost:* https://example.com",
    );
  });
});

describe("isAllowedEmbedOrigin", () => {
  const allowed = ["example.com", "shop.example.com"];

  it.each([
    "https://example.com",
    "https://shop.example.com",
    "https://example.com/",
    "http://localhost",
    "http://localhost:3000",
    "https://localhost:8443",
  ])("allows %j", (origin) => {
    expect(isAllowedEmbedOrigin(origin, allowed)).toBe(true);
  });

  it("allows localhost with no allowed hostnames", () => {
    expect(isAllowedEmbedOrigin("http://localhost:5173", [])).toBe(true);
  });

  it.each([
    "http://example.com",
    "https://other.com",
    "https://sub.example.com",
    "https://example.com.evil.com",
    "https://example.com:8443",
    "https://example.com/pricing",
    "https://user@example.com",
    "https://user:pass@example.com",
    "https://example.com?x=1",
    "ftp://localhost",
    "example.com",
    "not a url",
    "",
    "null",
  ])("refuses %j", (origin) => {
    expect(isAllowedEmbedOrigin(origin, allowed)).toBe(false);
  });
});

describe("embedPolicy", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("frames a known widget on its allowed domains", async () => {
    const lookup = vi.fn().mockResolvedValue({
      allowedHostnames: ["example.com"],
    });
    await expect(embedPolicy("KEY", lookup)).resolves.toEqual({
      contentSecurityPolicy: frameAncestors(["example.com"]),
      unknownKey: false,
    });
    expect(lookup).toHaveBeenCalledWith("KEY");
  });

  it("marks an unknown key for a 404, framed by the app only", async () => {
    await expect(
      embedPolicy("KEY", vi.fn().mockResolvedValue(null)),
    ).resolves.toEqual({ contentSecurityPolicy: SELF_ONLY, unknownKey: true });
  });

  it("falls back to the app only, without a 404, when the lookup fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(
      embedPolicy("KEY", vi.fn().mockRejectedValue(new Error("db down"))),
    ).resolves.toEqual({ contentSecurityPolicy: SELF_ONLY, unknownKey: false });
  });
});
