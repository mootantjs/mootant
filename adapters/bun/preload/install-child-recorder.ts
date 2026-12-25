import type { BunApi } from 'bun'

import { readFileSync, constants, writeSync, openSync } from 'node:fs'

import type { BunRecord } from '../types/bun-record'

import { createModuleFinder } from './create-module-finder'
import { findPlannedFile } from './find-planned-file'
import { isUnseenId } from './is-unseen-id'

/**
 * Makes a process or worker that a test of a dry run started tell which
 * switched files load in it, once each, in the out file of the unit. It changes
 * no module. One that Bun loads without asking for its text (`isUnseenId`)
 * counts as something names it. A process that outlives the unit finds no out
 * file any more and must not make one, so it tells nothing.
 *
 * @param bun - The object `Bun`.
 * @param unit - Paths of the out file and the switch plan of the unit, as JSON
 *   (`wrapSpawners`).
 */
export function installChildRecorder(bun: BunApi, unit: string): void {
  let { plan, out } = JSON.parse(unit) as { plan: string; out: string }
  let left: Set<string>
  let descriptor: number
  try {
    descriptor = openSync(out, constants.O_WRONLY | constants.O_APPEND)
    left = new Set(
      Object.keys(JSON.parse(readFileSync(plan, 'utf8')) as object),
    )
  } catch {
    return
  }
  let { stringify } = JSON
  let write = writeSync
  let finder = createModuleFinder(bun)

  /**
   * Tells of a module if it is a switched file.
   *
   * @param id - Its path with its query.
   */
  function tell(id: string): void {
    let file = findPlannedFile(id, name => left.has(name))
    if (file !== null) {
      let record: BunRecord = { kind: 'child', file }
      left.delete(file)
      write(descriptor, `${stringify(record)}\n`)
    }
  }

  bun.plugin({
    setup(build) {
      build.onResolve({ filter: /./u }, request => {
        let { path: id, kind } = request
        let directory = request.resolveDir ?? ''
        if (!finder.busy && (isUnseenId(id) || isUnseenId(directory))) {
          let [name = ''] = id.split('?', 1)
          let file = finder.find(name, directory, kind)
          tell(`${file ?? ''}${id.slice(name.length)}`)
        }
        return undefined
      })
      build.onLoad({ filter: /./u }, ({ path }) => {
        tell(path)
        return undefined
      })
    },
    name: 'mootant-child',
  })
}
