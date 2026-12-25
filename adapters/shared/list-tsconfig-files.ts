import { existsSync } from 'node:fs'
import path from 'node:path'

import { readTsconfigReferences } from './read-tsconfig-references'
import { readTsconfigExtends } from './read-tsconfig-extends'
import { addLinkedFiles } from './add-linked-files'

/**
 * Lists the `tsconfig.json` files that may decide how a loader, such as Vite or
 * tsx, transforms the files of a directory: the path of a `tsconfig.json` in
 * the directory and in every directory above it up to the first that has one,
 * so creating a closer one changes the list; with `jsconfig`, the path of a
 * `jsconfig.json` too in each directory without a `tsconfig.json`, which Bun
 * reads in its place, so the first of these that exists ends the walk as well;
 * with `references`, every file the found one references, as Vite takes the
 * options of a referenced file that includes the module, and the files those
 * reference in turn, which Vue's compiler reads to resolve types; and every
 * file any of them extends, through the whole chain.
 *
 * @param directory - Absolute path of the directory.
 * @param cache - Lists found before, by directory, with the same options;
 *   filled here.
 * @param options - What to follow.
 * @param options.references - Whether to follow `references`, which tsx never
 *   reads; off when omitted.
 * @param options.jsconfig - Whether a `jsconfig.json` counts where there is no
 *   `tsconfig.json`; off when omitted.
 * @returns Absolute paths, each once, missing files included.
 */
export function listTsconfigFiles(
  directory: string,
  cache: Map<string, string[]>,
  options: { references?: boolean; jsconfig?: boolean } = {},
): string[] {
  let cached = cache.get(directory)
  if (cached !== undefined) {
    return cached
  }
  let parent = path.dirname(directory)
  let files = [path.join(directory, 'tsconfig.json')]
  if (options.jsconfig && !existsSync(files[0]!)) {
    files.push(path.join(directory, 'jsconfig.json'))
  }
  if (existsSync(files.at(-1)!)) {
    if (options.references) {
      addLinkedFiles(files, readTsconfigReferences)
    }
    addLinkedFiles(files, readTsconfigExtends)
  } else if (parent !== directory) {
    files.push(
      ...listTsconfigFiles(parent, cache, options).filter(
        inherited => !files.includes(inherited),
      ),
    )
  }
  cache.set(directory, files)
  return files
}
