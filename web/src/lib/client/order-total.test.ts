import { describe, expect, it } from "vitest";

import { calculateOrderItemsTotal } from "./order-total";

describe("calculateOrderItemsTotal", () => {
  it("sums quantity and unit price pairs", () => {
    expect(calculateOrderItemsTotal([
      { quantity: 2, unitPrice: 150 },
      { quantity: 1.5, unitPrice: 80 },
    ])).toBe(420);
  });

  it("ignores incomplete item rows while agents are editing the form", () => {
    expect(calculateOrderItemsTotal([
      { quantity: Number.NaN, unitPrice: 150 },
      { quantity: 3, unitPrice: Number.NaN },
      { quantity: 4, unitPrice: 25 },
    ])).toBe(100);
  });

  it("ignores rows with a negative quantity so the total never goes below zero", () => {
    expect(calculateOrderItemsTotal([
      { quantity: -1, unitPrice: 300 },
      { quantity: 2, unitPrice: 50 },
    ])).toBe(100);
  });

  it("treats a zero quantity as contributing nothing to the total", () => {
    expect(calculateOrderItemsTotal([
      { quantity: 0, unitPrice: 300 },
      { quantity: 1, unitPrice: 75 },
    ])).toBe(75);
  });
});
