import { describe, it, expect } from "vitest";
import { GET, HEAD } from "../app/api/health/route";

describe("GET /api/health", () => {
  it("returns minimal no-store JSON status with no dependencies", async () => {
    const res = GET();
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    await expect(res.json()).resolves.toEqual({ status: "ok" });
  });

  it("supports HEAD for monitors that probe with HEAD", () => {
    const res = HEAD();
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
  });
});
