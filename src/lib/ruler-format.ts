/** Short, readable labels for ruler graduations. */
export function formatRulerLabel(offset: number): string {
  const rounded = Math.round(offset);
  const sign = rounded < 0 ? '-' : '+';
  const value = Math.abs(rounded);
  if (value >= 1_000_000) return `${sign}${Math.round(value / 1_000_000)}m`;
  if (value >= 10_000) return `${sign}${Math.round(value / 1_000)}k`;
  if (value >= 1_000) return `${sign}${(value / 1_000).toFixed(1)}k`;
  return `${sign}${value}`;
}
