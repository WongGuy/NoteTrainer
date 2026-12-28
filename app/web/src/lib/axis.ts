/**
 * The top of a chart's scale: four of the smallest round step (1, 1.5, 2, 2.5,
 * 3, 4, 5, 6, 8 times a power of ten) that reaches `v`, so the lines at each
 * quarter are round too. 101 → 120. Steps are kept whole unless `whole` is false.
 */
export function niceCeil(v: number, whole = true): number {
  const quarter = v / 4;
  const p = 10 ** Math.floor(Math.log10(quarter));
  for (const m of [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) {
    const step = m * p;
    if (step >= quarter && (!whole || Number.isInteger(step))) return 4 * step;
  }
  return 40 * p;
}
