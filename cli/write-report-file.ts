import { writeFile, mkdir } from 'node:fs/promises'
import path from 'node:path'

/**
 * Writes a report file, such as the HTML or the SARIF report, creating its
 * directory when it does not exist yet.
 *
 * @param file - Absolute path of the report.
 * @param text - Contents to write.
 */
export async function writeReportFile(
  file: string,
  text: string,
): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true })
  await writeFile(file, text)
}
