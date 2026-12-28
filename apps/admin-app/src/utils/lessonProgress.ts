export const EMPTY_COURSE_STEPS_LABEL = 'الكورس لسه مفيهوش خطوات';

export function computeRatioPercent(done: number, total: number): number {
  const safeTotal = Number(total) || 0;
  if (safeTotal <= 0) return 0;
  const safeDone = Math.max(0, Math.min(safeTotal, Number(done) || 0));
  return Math.round((safeDone / safeTotal) * 100);
}
