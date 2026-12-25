import path from 'node:path'

import { findPlannedFile } from './find-planned-file'
import { isUnseenId } from './is-unseen-id'

/**
 * `path.isAbsolute` as this module loads.
 */
let { isAbsolute } = path

/**
 * What the hooks of a unit know of the ids and files that Bun loaded.
 */
interface SeenModules {
  /**
   * Files whose switched text ran.
   */
  served: ReadonlySet<string>

  /**
   * Ids of the modules that Bun asked about or a hook resolved, but for those
   * of CommonJS that a statement names, which mootant leaves to Bun.
   */
  asked: ReadonlySet<string>
}

/**
 * Lists the switched files that ran without their switched text. Bun asked
 * about some of them and that text never ran: a plugin of the project read the
 * file in a way of its own, or mootant left the file to Bun, as one whose text
 * on the disk changed or that `bun build` made. Others Bun loaded without a
 * question to mootant: through a plugin, under a namespace of its own
 * (`own:/a/b.ts`), or under an id about which it asks no hook (`isUnseenId`)
 * and whose name mootant did not see, or saw in a statement that names
 * CommonJS, which it leaves to Bun. A file whose switched text ran counts only
 * for the last, as a plugin may pass it on or load it in parts. A module that
 * threw is not in the cache and counts for nothing.
 *
 * @param cached - Keys of Bun's cache of modules.
 * @param planned - Tells whether the unit switches a file.
 * @param seen - What the hooks know.
 * @returns Absolute paths, each once.
 */
export function listPastFiles(
  cached: readonly string[],
  planned: (file: string) => boolean,
  seen: SeenModules,
): string[] {
  let past = new Set<string>()
  for (let key of cached) {
    let named = !isAbsolute(key)
    let id = named ? key.slice(key.indexOf(':') + 1) : key
    let file = findPlannedFile(id, planned)
    if (
      file !== null &&
      (named || seen.asked.has(key) ? !seen.served.has(file) : isUnseenId(id))
    ) {
      past.add(file)
    }
  }
  return [...past]
}
