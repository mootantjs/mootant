import path from 'node:path'

import type { ReportFileFormat } from '../../types/run/report-file'

import { REPORT_FORMATS } from './report-formats'

/**
 * Extensions of report files with their formats, the longest first, so
 * `.sarif.json` is not taken for `.json`.
 */
let extensions = Object.entries(REPORT_FORMATS)
  .flatMap(([format, { extensions: endings }]) =>
    endings.map(extension => ({
      format: format as ReportFileFormat,
      extension,
    })),
  )
  .toSorted((left, right) => right.extension.length - left.extension.length)

/**
 * Tells the format of a report file by its extension, in any case
 * (`REPORT_FORMATS`).
 *
 * @param file - Path of the report.
 * @returns The format, or null for a path that does not end in one of the
 *   extensions, such as one with a separator after it, or that has no name
 *   before it.
 */
export function getReportFormat(file: string): ReportFileFormat | null {
  let { length } = path.basename(file)
  let lower = file.toLowerCase()
  let match = extensions.find(
    ({ extension }) => length > extension.length && lower.endsWith(extension),
  )
  return match?.format ?? null
}
