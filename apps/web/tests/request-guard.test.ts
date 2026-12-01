import { describe, expect, it } from "vitest";

import { rejectUnsafeRequest } from "@/server/request-guard";

function request(
  method: string,
  headers: Record<string, string>,
  url = "http://app.example/api/v1/onboarding/workspace",
) {
  return new Request(url, {
    method,
    headers: { host: "app.example", ...headers },
  });
}

const json = { "content-type": "application/json" };

describe("rejectUnsafeRequest", () => {
  it("lets safe methods through, whatever their origin", () => {
    for (const method of ["GET", "HEAD"]) {
      expect(
        rejectUnsafeRequest(request(method, { origin: "https://evil.test" }), {
          requireJson: true,
        }),
      ).toBeNull();
    }
  });

  it("refuses a mutation from another origin with 403", () => {
    for (const origin of [
      "https://evil.test",
      "http://app.example:8080",
      "null",
      "not a url",
    ]) {
      expect(
        rejectUnsafeRequest(request("POST", { origin, ...json }), {
          requireJson: false,
        })?.status,
      ).toBe(403);
    }
  });

  it("compares the full origin and honours Sec-Fetch-Site", () => {
    const status = (headers: Record<string, string>) =>
      rejectUnsafeRequest(request("POST", { ...json, ...headers }), {
        requireJson: false,
      })?.status;
    // Same host, different scheme.
    expect(status({ origin: "https://app.example" })).toBe(403);
    // A browser-marked cross-site request without Origin.
    expect(status({ "sec-fetch-site": "cross-site" })).toBe(403);
    // Behind a proxy: first forwarded host/proto are the client-facing ones.
    expect(
      status({
        origin: "https://app.example",
        "x-forwarded-host": "app.example, internal.local",
        "x-forwarded-proto": "https",
      }),
    ).toBeUndefined();
    expect(
      status({ origin: "http://app.example", "sec-fetch-site": "same-origin" }),
    ).toBeUndefined();
  });

  it("accepts a same-origin mutation and one without Origin", () => {
    expect(
      rejectUnsafeRequest(
        request("POST", { origin: "http://app.example", ...json }),
        { requireJson: true },
      ),
    ).toBeNull();
    expect(
      rejectUnsafeRequest(request("POST", json), { requireJson: true }),
    ).toBeNull();
  });

  it("compares against the forwarded host behind a proxy", () => {
    expect(
      rejectUnsafeRequest(
        request("POST", {
          origin: "https://desk.example",
          "x-forwarded-host": "desk.example",
          "x-forwarded-proto": "https",
          ...json,
        }),
        { requireJson: true },
      ),
    ).toBeNull();
  });

  it("refuses non-JSON mutation bodies on the REST API with 415", () => {
    for (const type of [
      "application/x-www-form-urlencoded",
      "multipart/form-data; boundary=x",
      "text/plain",
    ]) {
      expect(
        rejectUnsafeRequest(request("POST", { "content-type": type }), {
          requireJson: true,
        })?.status,
      ).toBe(415);
    }
    expect(
      rejectUnsafeRequest(request("POST", {}), { requireJson: true })?.status,
    ).toBe(415);
    expect(
      rejectUnsafeRequest(
        request("POST", { "content-type": "application/json; charset=utf-8" }),
        { requireJson: true },
      ),
    ).toBeNull();
  });

  it("allows RPCLink's multipart bodies on /api/rpc", () => {
    expect(
      rejectUnsafeRequest(
        request(
          "POST",
          {
            origin: "http://app.example",
            "content-type": "multipart/form-data; boundary=x",
          },
          "http://app.example/api/rpc/onboarding/createWorkspace",
        ),
        { requireJson: false },
      ),
    ).toBeNull();
  });
});
