import type { useTranslations } from "next-intl";

/**
 * Shared chart accessibility helpers.
 *
 * Every chart renders its numbers as a text summary through the
 * `analytics.chartA11y` messages, so screen readers get the underlying data
 * instead of an anonymous SVG. Keeping the sentence builders here ensures the
 * portfolio analytics charts (`AnalyticsCharts`) and the marketplace/portfolio
 * widgets (`Charts`) produce the same summary format.
 */
export type AnalyticsChartTranslator = ReturnType<typeof useTranslations<"analytics">>;

/** Render a time series as a sentence: title, point count, then every value. */
export function describeSeries<T extends object>(
  title: string,
  rows: T[],
  labelKey: keyof T,
  valueKey: keyof T,
  format: (value: number) => string,
  t: AnalyticsChartTranslator,
  formatLabel: (value: string) => string = (value) => value
): string {
  if (rows.length === 0) return t("chartA11y.empty", { title });
  const points = rows
    .map((row) => `${formatLabel(String(row[labelKey]))}: ${format(Number(row[valueKey]))}`)
    .join(t("chartA11y.separator"));
  return t("chartA11y.series", { title, count: rows.length, points });
}

/** Render a proportional breakdown as a sentence. */
export function describeDistribution(
  title: string,
  slices: Array<{ name: string; value: number }>,
  format: (value: number) => string,
  t: AnalyticsChartTranslator
): string {
  if (slices.length === 0) return t("chartA11y.empty", { title });
  const segments = slices
    .map((s) => t("chartA11y.segment", { name: s.name, value: format(s.value) }))
    .join(t("chartA11y.separator"));
  return t("chartA11y.distribution", { title, count: slices.length, segments });
}
