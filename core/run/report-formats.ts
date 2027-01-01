/**
 * Formats of report files: the endings of their paths, which name the format,
 * and whether a run that writes one lists the candidates its mutators skipped.
 * `.sarif.json` is the other name SARIF gives its files.
 */
export const REPORT_FORMATS = {
  sarif: { extensions: ['.sarif', '.sarif.json'], needsSkipped: false },
  json: { extensions: ['.json'], needsSkipped: false },
  html: { extensions: ['.html'], needsSkipped: true },
} as const
