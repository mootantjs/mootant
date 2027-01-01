import { readlink, stat } from 'node:fs/promises'
import path from 'node:path'

import type { ReportFile } from '../../types/run/report-file'

/**
 * Checks that no report file of a run would replace its configuration file or a
 * report of another format, also when the paths differ but lead to one file:
 * through a link, symbolic or hard, or by their case where the file system
 * ignores it. Two paths of one format may lead to one file, as both reports are
 * the same.
 *
 * @param reports - Report files of the run.
 * @param config - Absolute path of the configuration file, or null without one.
 * @throws Error - When a report file is the configuration file or a report of
 *   another format.
 */
export async function checkReportFiles(
  reports: readonly ReportFile[],
  config: string | null,
): Promise<void> {
  let configKey = config === null ? null : await getFileKey(config)
  let keys = await Promise.all(reports.map(({ file }) => getFileKey(file)))
  let written = new Map<string, ReportFile>()
  for (let [index, report] of reports.entries()) {
    let key = keys[index]!
    if (key === configKey) {
      throw new Error(
        `The report ${report.file} would replace the configuration file; give it another path.`,
      )
    }
    let other = written.get(key)
    if (other && other.format !== report.format) {
      throw new Error(
        `The reports ${other.file} and ${report.file} would be written to the same file; give them different paths.`,
      )
    }
    written.set(key, report)
  }
}

/**
 * Builds a key that two paths share when a write to them changes one file.
 *
 * @param file - Absolute path.
 * @returns Device, inode and time of creation of the file, which tells files
 *   apart where the file system has no inodes; before the file exists, the path
 *   a write would create: the target of a link, else the path as given.
 */
async function getFileKey(file: string): Promise<string> {
  try {
    let { birthtimeNs, dev, ino } = await stat(file, { bigint: true })
    return [dev, ino, birthtimeNs].join(':')
  } catch {
    try {
      return path.resolve(path.dirname(file), await readlink(file))
    } catch {
      return file
    }
  }
}
