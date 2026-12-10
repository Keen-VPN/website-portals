import { describe, expect, it } from "vitest";
import { resolvePlanDefaultSeats } from "@/constants/pricing";

describe("resolvePlanDefaultSeats", () => {
  it("uses five seats when the catalog omits a count", () => {
    expect(resolvePlanDefaultSeats({})).toBe(5);
    expect(resolvePlanDefaultSeats(null)).toBe(5);
  });

  it("floors catalog values and keeps the result inside 2 to 25", () => {
    expect(resolvePlanDefaultSeats({ minSeats: 2.9, defaultSeats: 5.8 })).toBe(
      5,
    );
    expect(resolvePlanDefaultSeats({ minSeats: 30, defaultSeats: 40 })).toBe(
      25,
    );
    expect(resolvePlanDefaultSeats({ minSeats: 1, defaultSeats: 1 })).toBe(2);
    expect(
      resolvePlanDefaultSeats({ minSeats: Number.NaN, defaultSeats: Number.POSITIVE_INFINITY }),
    ).toBe(5);
  });
});
