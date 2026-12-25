import type { BunApi } from 'bun'

import { createRecordWriter } from '../../shared/preload/create-record-writer'

/**
 * Namespace that the modules of the project get, so that Bun does not load
 * their files.
 */
const NAMESPACE = 'mootant'

/**
 * Makes a run of `bun test` list its test files in place of running them: every
 * module gets an empty text, so nothing of the project runs, and a test file is
 * told by `Bun.main`, which Bun sets before it looks one up. So the names, the
 * filters, the ignored paths, the links and the order are Bun's own. The hook
 * that resolves names sees every file, where Bun asks none about the text of a
 * file with a colon in its path.
 *
 * @param bun - The object `Bun`.
 * @param out - Absolute path of the file that gets a JSON line with the path of
 *   each test file.
 */
export function installLister(bun: BunApi, out: string): void {
  let write = createRecordWriter(out)
  bun.plugin({
    setup(build) {
      build.onResolve({ filter: /./u }, ({ path }) => {
        if (path === bun.main) {
          write({ file: path })
        }
        return { namespace: NAMESPACE, path }
      })
      build.onLoad({ namespace: NAMESPACE, filter: /./u }, () => ({
        contents: '',
        loader: 'js',
      }))
    },
    name: 'mootant-list',
  })
}
