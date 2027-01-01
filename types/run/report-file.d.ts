import type { REPORT_FORMATS } from '../../core/run/report-formats'

/**
 * Report a run writes to a file.
 */
export interface ReportFile {
  /**
   * What the file holds, as its extension names it.
   */
  format: ReportFileFormat

  /**
   * Absolute path of the report.
   */
  file: string
}

/**
 * Format of a report file, a key of the registry, which the extension of its
 * path names (`getReportFormat`).
 */
export type ReportFileFormat = keyof typeof REPORT_FORMATS
