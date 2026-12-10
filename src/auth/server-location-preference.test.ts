import { afterEach, describe, expect, it, vi } from "vitest";
import { submitServerLocationPreference } from "@/auth/backend";

describe("submitServerLocationPreference", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it("posts platform web with the requested region and reason", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ success: true }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await submitServerLocationPreference({
      region: "Nigeria",
      reason: "Closer to home",
    });

    expect(result).toEqual({ success: true });
    const [url, init] = fetchMock.mock.calls[0] as [
      string,
      { method: string; body: string },
    ];
    expect(url).toContain("/v1/user/preferences/server-locations");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body)).toEqual({
      region: "Nigeria",
      reason: "Closer to home",
      platform: "web",
    });
  });
});
