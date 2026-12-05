import { describe, expect, it } from "vitest";

import { computeRemainingBalance } from "./payment-balance";

describe("computeRemainingBalance", () => {
  it("subtracts the entered amount from the remaining balance", () => {
    expect(computeRemainingBalance(1000, 500)).toEqual({ remaining: 500, overpayment: 0 });
  });

  it("shows the full remaining balance when nothing is entered yet", () => {
    expect(computeRemainingBalance(1000, 0)).toEqual({ remaining: 1000, overpayment: 0 });
  });

  it("treats an empty or non-numeric amount as zero", () => {
    expect(computeRemainingBalance(1000, "")).toEqual({ remaining: 1000, overpayment: 0 });
    expect(computeRemainingBalance(1000, Number.NaN)).toEqual({ remaining: 1000, overpayment: 0 });
  });

  it("clamps to zero and reports the overpayment when the amount exceeds the balance", () => {
    expect(computeRemainingBalance(1000, 1200)).toEqual({ remaining: 0, overpayment: 200 });
  });

  it("keeps centavo amounts exact", () => {
    expect(computeRemainingBalance(1000, 333.33)).toEqual({ remaining: 666.67, overpayment: 0 });
    expect(computeRemainingBalance(0.3, 0.1)).toEqual({ remaining: 0.2, overpayment: 0 });
    expect(computeRemainingBalance(0.1, 0.3)).toEqual({ remaining: 0, overpayment: 0.2 });
  });

  it("ignores a negative amount", () => {
    expect(computeRemainingBalance(1000, -50)).toEqual({ remaining: 1000, overpayment: 0 });
  });
});
