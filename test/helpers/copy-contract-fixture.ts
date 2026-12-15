import {
  writeFile,
  realpath,
  symlink,
  mkdtemp,
  mkdir,
  cp,
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

/**
 * Directory of the contract fixture: the sources a run mutates, the modules the
 * tests use, and a folder of equivalent tests per test runner.
 */
let fixture = path.resolve(import.meta.dirname, '../fixtures/contract')

/**
 * Directory of the repository's packages.
 */
let packages = path.resolve(import.meta.dirname, '../../node_modules')

/**
 * Copies the contract fixture into a new temporary directory: the shared `src`
 * and `lib`, then the folder of one test runner with only the named test files.
 * The copy gets a `node_modules` of its own, which links to the repository's
 * packages, so that what test runners write there stays in the copy.
 *
 * @param options - What the copy holds.
 * @param options.variant - Folder of the test runner, such as `vitest`.
 * @param options.tests - Test files to keep by name, such as `price` for
 *   `test/price.test.js`.
 * @param options.packages - Packages of the copy by name, each with the folder
 *   of the repository's package it links to, such as `{ jest: 'jest-29' }`.
 * @param options.config - Mootant configuration of the copy, written to
 *   `mootant.config.js`; none when omitted.
 * @returns Real path of the copy.
 */
export async function copyContractFixture(options: {
  packages?: Record<string, string>
  config?: object
  variant: string
  tests: string[]
}): Promise<string> {
  let root = await realpath(
    await mkdtemp(path.join(tmpdir(), 'mootant-contract-')),
  )
  let tests = new Set(options.tests.map(name => `${name}.test.js`))
  await cp(path.join(fixture, 'src'), path.join(root, 'src'), {
    recursive: true,
  })
  await cp(path.join(fixture, 'lib'), path.join(root, 'lib'), {
    recursive: true,
  })
  await cp(path.join(fixture, options.variant), root, {
    filter: source =>
      !source.endsWith('.test.js') || tests.has(path.basename(source)),
    recursive: true,
  })
  await mkdir(path.join(root, 'node_modules'))
  if (options.packages) {
    await Promise.all(
      Object.entries(options.packages).map(([name, target]) =>
        symlink(
          path.join(packages, target),
          path.join(root, 'node_modules', name),
        ),
      ),
    )
  }
  if (options.config) {
    await writeFile(
      path.join(root, 'mootant.config.js'),
      `export default ${JSON.stringify(options.config)}\n`,
    )
  }
  return root
}
