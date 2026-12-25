import type { Dirent } from 'node:fs'

import { readdir } from 'node:fs/promises'
import path from 'node:path'

import { getDisplayPath } from '../../core/run/get-display-path'
import { compareCodeUnits } from '../../core/compare-code-units'
import { readTestChains } from '../shared/read-test-scripts'
import { readBunCall } from './read-bun-call'

/**
 * Lists the folders below the root whose `package.json` has a test script that
 * calls `bun test` (`readBunCall`), such as the packages of a monorepo, but
 * none in `node_modules` or below a folder whose name starts with a dot.
 *
 * @param root - Project root.
 * @returns The folders from the root with `/`, sorted (`compareCodeUnits`).
 */
export async function listScriptFolders(root: string): Promise<string[]> {
  let found: string[] = []
  /**
   * Looks into the folders of a folder, and notes those with a call.
   *
   * @param folder - Absolute path of the folder.
   */
  async function walk(folder: string): Promise<void> {
    let entries: Dirent[] = []
    try {
      entries = await readdir(folder, { withFileTypes: true })
    } catch {}
    await Promise.all(
      entries.map(async entry => {
        if (
          !entry.isDirectory() ||
          entry.name.startsWith('.') ||
          entry.name === 'node_modules'
        ) {
          return
        }
        let below = path.join(folder, entry.name)
        let scripts = await readTestChains(below)
        if (
          scripts.some(({ chain }) =>
            chain.some(words => readBunCall(words, []) !== null),
          )
        ) {
          found.push(getDisplayPath(below, root))
        }
        await walk(below)
      }),
    )
  }
  await walk(root)
  return found.toSorted(compareCodeUnits)
}
