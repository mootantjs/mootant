import type { BunDryFile } from '../../adapters/bun/types/bun-dry-file'
import type { DryFile } from '../../types/adapter/dry-file'

/**
 * Creates what a dry run with switched files showed of a test file: one that
 * passed without a test in no time, unless told otherwise.
 *
 * @param file - Absolute path of the test file.
 * @param fields - Fields that differ, those of the file itself in `entry`.
 * @returns What the session keeps of the test file.
 */
export function createBunDryFile(
  file: string,
  fields: Partial<Omit<BunDryFile, 'entry'>> & {
    entry?: Partial<DryFile>
  } = {},
): BunDryFile {
  return {
    nodeTest: false,
    whole: false,
    tests: [],
    past: [],
    code: 0,
    time: 0,
    ...fields,
    entry: {
      concurrent: false,
      loadFailed: false,
      hookDuration: 0,
      loadDuration: 0,
      project: '',
      errors: [],
      covers: [],
      hits: 0,
      file,
      ...fields.entry,
    },
  }
}
