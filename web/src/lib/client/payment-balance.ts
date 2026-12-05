function toCents(value: number) {
  return Math.round(value * 100);
}

export function computeRemainingBalance(remaining: number, entered: number | string) {
  const amount = Number(entered);
  const safeAmount = Number.isFinite(amount) && amount > 0 ? amount : 0;
  const differenceInCents = toCents(remaining) - toCents(safeAmount);

  return {
    remaining: Math.max(differenceInCents, 0) / 100,
    overpayment: Math.max(-differenceInCents, 0) / 100,
  };
}