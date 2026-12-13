import path from 'node:path'

import { readImportSpecifiers } from './read-import-specifiers'

/**
 * A relative module specifier: `.`, `..`, or one that starts with `./` or
 * `../`.
 */
const RELATIVE_PATTERN = /^\.\.?(?:\/|$)/u

/**
 * Reads what each test file imports through relative specifiers
 * (`readImportSpecifiers`): static imports other than type-only ones,
 * re-exports and dynamic imports of a plain string. Specifiers are resolved
 * against the directory of the test file as written, without a query and
 * without trying extensions. A test file that cannot be read or parsed imports
 * nothing; the order of its test files then falls back to cost.
 *
 * @param files - Absolute paths of the test files.
 * @returns Absolute import targets by test file path.
 */
export async function readTestImports(
  files: Iterable<string>,
): Promise<Map<string, string[]>> {
  let entries = await Promise.all(
    [...new Set(files)].map(async file => {
      let directory = path.dirname(file)
      let targets = (await readImportSpecifiers(file))
        .filter(specifier => specifier !== null)
        .map(specifier => specifier.split('?', 1)[0]!)
        .filter(specifier => RELATIVE_PATTERN.test(specifier))
        .map(specifier => path.resolve(directory, specifier))
      return [file, [...new Set(targets)]] as const
    }),
  )
  return new Map(entries.map(([file, targets]) => [file, [...targets]]))
}
