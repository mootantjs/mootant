import type { NodeTestCommand } from './types/node-test-command'

import { getDefaultPatterns } from './get-default-patterns'
import { listNodeTestFiles } from './list-node-test-files'
import { findGlobFiles } from './find-glob-files'
import { findPathFiles } from './find-path-files'
import { listBorpFiles } from './list-borp-files'

/**
 * Lists the test files that the project's test command runs, from the words
 * that its shell hands to the tool. `node --test`, also as tsx starts it, reads
 * them as paths on Node 20 (`findPathFiles`) and as globs from Node 22 on
 * (`findGlobFiles`). Those of better-node-test and borp, or the default globs
 * of better-node-test, read as the `files` option does (`listNodeTestFiles`);
 * what borp runs without words depends on its version (`listBorpFiles`).
 *
 * @param command - Test command of the project.
 * @param place - Where and with what its tests run.
 * @param place.directory - Work directory of the run.
 * @param place.version - Version of the Node binary, such as `v24.1.0`.
 * @param place.strips - Whether the test processes strip TypeScript types.
 * @param place.node - Node binary that runs the tests.
 * @param place.root - Project root, where the command runs.
 * @returns Absolute paths, those of links as they are.
 * @throws {Error} When Node fails on what the command names, or mootant cannot
 *   tell what that is.
 */
export async function listCommandFiles(
  command: NodeTestCommand,
  place: {
    directory: string
    version: string
    strips: boolean
    node: string
    root: string
  },
): Promise<string[]> {
  let { files, tool } = command
  let { version, strips, root } = place
  if (tool === 'borp' && files.length === 0) {
    return listBorpFiles(root, strips)
  }
  if (tool === 'bnt' || tool === 'borp') {
    return listNodeTestFiles(root, files, getDefaultPatterns(tool, strips))
  }
  return Number.parseInt(version.slice(1)) < 22 ?
      findPathFiles(files, place)
    : findGlobFiles(files, { ...place, tool })
}
