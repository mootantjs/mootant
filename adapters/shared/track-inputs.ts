import type { InputTracking } from './types/input-tracking'

import { createInputFilter } from './create-input-filter'
import { trackEnvironment } from './track-environment'
import { trackFileInputs } from './track-file-inputs'

/**
 * Name under which Node lists its module of SQLite once the code loaded it.
 */
const DATABASES = 'NativeModule sqlite'

/**
 * Names of the modules of Node that the process loaded, which Node adds to as
 * it loads more; none in Bun.
 */
let loaded = (Reflect.get(process, 'moduleLoadList') ?? []) as string[]

/**
 * Starts recording what the code of a test process or worker reads: the files
 * and directories read through `node:fs` that count as inputs, inside the
 * project root or outside it (`createInputFilter`), those of them it changed
 * itself, whether it changed any path that would count, or opened one in a way
 * that lets it, where another run of it finds what is left, and the environment
 * variables, apart from those the test runner reads on its own, and apart from
 * reads of the names in `skipped` while they are in it. The databases of
 * `node:sqlite` go past `node:fs`, so code that loaded that module may have
 * changed one. Once `follow` returned what was read, each variable and file
 * read for the first time goes to its receiver as it is read, with no read held
 * back by a listing of the variables (`late`), since the process may end before
 * the listing does; before it returns, the reads a listing deferred are taken
 * in, as `stop` takes them.
 *
 * @param places - Project root and work directory of the run, which decide what
 *   counts.
 * @param places.directory - Work directory of the run.
 * @param places.root - Project root.
 * @param environment - Variables the test runner reads on its own and the
 *   holder of its `metaEnv`, if any, as `trackEnvironment` takes them; passed
 *   to each of its calls, with `late` from `follow` on.
 * @returns The files read so far, whether a path is one the code wrote or lies
 *   in a directory that `mkdtemp` made, whether the code may have changed one
 *   that counts, the functions that take in a path which it reads or changes in
 *   another way than through `node:fs`, `process.env` as Node made it, the
 *   names whose reads go unrecorded, the function that returns what was read
 *   and hands on what is read for the first time from then on, and the one that
 *   stops recording and returns what was read.
 */
export function trackInputs(
  places: { directory: string; root: string },
  environment: Parameters<typeof trackEnvironment>[0],
): InputTracking {
  let variables = new Set<string>()
  let skipped = new Set<string>()
  let receive: Parameters<InputTracking['follow']>[0] | null = null
  let counts = createInputFilter(places)
  let changed = false
  let tracking = trackFileInputs(
    counts,
    file => {
      receive?.({ environment: [], files: [file] })
    },
    file => {
      changed ||= counts(file)
    },
  )

  /**
   * Tells whether the code may have changed a path that counts.
   *
   * @returns True once it did or could have.
   */
  function writes(): boolean {
    return changed || loaded.includes(DATABASES)
  }

  /**
   * Lists what was read so far, with whether the code may have changed a path.
   *
   * @param read - Files read, and those of them that the code changed.
   * @returns What `stop` and `follow` return.
   */
  function describe(
    read: ReturnType<typeof tracking.list>,
  ): ReturnType<InputTracking['stop']> {
    return {
      environment: [...variables].toSorted(),
      writes: writes(),
      ...read,
    }
  }

  /**
   * Records the name of a variable read, unless its reads go unrecorded, and
   * hands a name read for the first time to the receiver of `follow`, if any.
   *
   * @param name - Name of the variable, or `*`.
   */
  function record(name: string): void {
    if (!skipped.has(name) && !variables.has(name)) {
      variables.add(name)
      receive?.({ environment: [name], files: [] })
    }
  }

  let real = trackEnvironment(environment, record)
  return {
    follow: next => {
      trackEnvironment({ ...environment, late: true }, record)
      let read = describe(tracking.list())
      receive = next
      return read
    },
    stop: () => {
      let read = tracking.stop()
      trackEnvironment(environment, null)
      return describe(read)
    },
    temporary: tracking.temporary,
    change: tracking.change,
    files: tracking.files,
    write: tracking.write,
    owns: tracking.owns,
    read: tracking.read,
    skipped,
    writes,
    real,
  }
}
