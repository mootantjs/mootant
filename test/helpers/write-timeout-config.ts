import { writeFile } from 'node:fs/promises'
import path from 'node:path'

/**
 * Writes a configuration with a timeout that a busy machine does not use up
 * into the directory runs start from: a unit past its time budget gets a
 * `worker-hang` warning, which the rows that compare diagnostics would see.
 *
 * @param directory - Directory the runs start from.
 */
export async function writeTimeoutConfig(directory: string): Promise<void> {
  await writeFile(
    path.join(directory, '.mootantrc.json'),
    JSON.stringify({ run: { timeout: { constant: 10_000 } } }),
  )
}
