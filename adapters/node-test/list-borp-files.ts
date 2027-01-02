import { readFileSync } from 'node:fs'
import path from 'node:path'

import { locatePackage } from '../../core/files/locate-package'
import { getDefaultPatterns } from './get-default-patterns'
import { listNodeTestFiles } from './list-node-test-files'

/**
 * Lists the test files that borp runs when its command names none. From 1.0 on
 * these include TypeScript ones, whether Node can run them or not. Before that
 * borp runs only JavaScript, which `tsc` or another tool may have written from
 * the TypeScript tests. Such a test loads compiled code, where mootant switches
 * no mutants, so a project that has TypeScript tests has to name the files.
 *
 * @param root - Project root, which borp is found from.
 * @param strips - Whether the test processes strip TypeScript types, which
 *   decides about TypeScript files when borp is not installed.
 * @returns Absolute paths, those of links as they are.
 * @throws {Error} When borp is older than 1.0 and there are TypeScript tests.
 */
export function listBorpFiles(root: string, strips: boolean): string[] {
  let directory = locatePackage('borp', root)
  if (directory === null) {
    return listNodeTestFiles(root, [], getDefaultPatterns('borp', strips))
  }
  let { version } = JSON.parse(
    readFileSync(path.join(directory, 'package.json'), 'utf8'),
  ) as { version: string }
  let files = listNodeTestFiles(root, [], getDefaultPatterns('borp', true))
  let typescript = files.find(file => file.endsWith('ts'))
  if (typescript !== undefined && version.startsWith('0.')) {
    throw new Error(
      `borp ${version} runs only JavaScript tests, and mootant cannot tell whether ${path.relative(root, typescript)} is compiled for it. If not, set nodeTestAdapter({ files }) to ['**/*.test.{cjs,mjs,js}']. If so, set it to the sources of the tests, and execArgv to ['--import', 'tsx'] when they import .ts files by .js names.`,
    )
  }
  return files
}
