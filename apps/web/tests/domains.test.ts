import { describe, expect, it } from "vitest";

import { LOCALHOST, normalizeHostname } from "@/server/domains";

describe("normalizeHostname", () => {
  it.each([
    ["example.com", "example.com"],
    ["Example.COM", "example.com"],
    ["  example.com  ", "example.com"],
    ["https://example.com/pricing", "example.com"],
    ["http://example.com", "example.com"],
    ["HTTPS://Shop.Example.com/a?b=c#d", "shop.example.com"],
    ["example.com:8080", "example.com"],
    ["https://example.com:8443/x", "example.com"],
    ["example.com.", "example.com"],
    ["example.com/path", "example.com"],
    ["sub-domain.example.co.uk", "sub-domain.example.co.uk"],
    ["münchen.de", "xn--mnchen-3ya.de"],
    ["xn--mnchen-3ya.de", "xn--mnchen-3ya.de"],
    ["a1.io", "a1.io"],
  ])("normalizes %j to %j", (input, expected) => {
    expect(normalizeHostname(input)).toBe(expected);
  });

  it.each([
    "localhost",
    "LOCALHOST",
    "localhost:3000",
    "http://localhost:3000/x",
    "localhost.",
  ])("recognizes %j as localhost", (input) => {
    expect(normalizeHostname(input)).toBe(LOCALHOST);
  });

  it.each([
    ["empty", ""],
    ["blank", "   "],
    ["a single label", "example"],
    ["an IPv4 address", "192.168.0.1"],
    ["an IPv4 URL", "http://127.0.0.1:3000"],
    ["an IPv6 address", "[::1]"],
    ["a wildcard", "*.example.com"],
    ["userinfo", "user@example.com"],
    ["userinfo with password", "https://user:pass@example.com"],
    ["inner spaces", "exa mple.com"],
    ["a semicolon", "example.com;script-src *"],
    ["a quote", "example.com'"],
    ["a double quote", '"example.com"'],
    ["a comma", "a.com,b.com"],
    ["a backslash", "example.com\\evil.com"],
    ["a non-http scheme", "ftp://example.com"],
    ["a javascript URL", "javascript:alert(1)"],
    ["a data URL", "data:text/html,hi"],
    ["an underscore", "my_site.example.com"],
    ["a leading hyphen label", "-example.com"],
    ["a trailing hyphen label", "example-.com"],
    ["empty labels", "example..com"],
    ["a numeric TLD", "example.123"],
    ["a label over 63 characters", `${"a".repeat(64)}.com`],
    ["a hostname over 253 characters", `${"a.".repeat(127)}com`],
    ["a newline", "example.com\nevil.com"],
    ["a NUL byte", "example.com\u0000"],
  ])("refuses %s", (_label, input) => {
    expect(normalizeHostname(input)).toBeNull();
  });
});
