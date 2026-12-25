import { stripVTControlCharacters } from 'node:util'
import { realpathSync } from 'node:fs'
import path from 'node:path'

import type { BunSessionStart } from './types/bun-session-start'
import type { BunRuntime } from './types/bun-runtime'
import type { BunFlags } from './types/bun-flags'

import { askBun } from './ask-bun'

/**
 * Milliseconds the listing may take.
 */
const LIST_LIMIT = 60_000

/**
 * Drive letter of a path, as far as Bun knows them: it takes `A:` and `Z:` for
 * the namespace of a plugin.
 */
const DRIVE = /^[b-y]:/iu

/**
 * A line with which Bun tells why it stops, but for the one about a project
 * without test files.
 */
const ERROR_LINE = /^error: (?!0 test files ).*$/mu

/**
 * Lists the test files that the command runs, in the order Bun runs them. Bun
 * finds them itself: a run of `bun test` with the paths, filters and other
 * choices of the command, in which mootant's lister gives every module an empty
 * text, so nothing of the project runs (`installLister`) and Bun ends with 0.
 * Bun asks no plugin about the text of files below a folder whose path has a
 * colon, so a project there stops the start.
 *
 * @param start - What the start of the session has so far.
 * @param runtime - The project's Bun.
 * @param flags - What chooses the test files: the flags of the command, and its
 *   paths and filters.
 * @returns Real absolute paths, each once.
 * @throws {Error} When the real path of the root has a colon, when Bun stops
 *   before it listed the files or past the time limit, and when it finds none.
 * @throws The reason of the context's signal once it aborted.
 */
export async function listBunTestFiles(
  start: BunSessionStart,
  runtime: BunRuntime,
  flags: Pick<BunFlags, 'choice' | 'files'>,
): Promise<string[]> {
  let { root } = start.context
  let real = realpathSync(root)
  if (real.replace(DRIVE, '').includes(':')) {
    throw new Error(
      `Bun asks no plugin about files below ${real}, whose path has a colon, so mootant cannot run there; move the project.`,
    )
  }
  let out = path.join(start.directory, 'files.jsonl')
  let outcome = await askBun<{ file: string }>(start, {
    args: [
      'test',
      `--config=${runtime.listConfig}`,
      ...flags.choice,
      '--',
      ...flags.files,
    ],
    env: { MOOTANT_LIST: out },
    bun: runtime.binary,
    limit: LIST_LIMIT,
    out,
  })
  if (outcome.hung) {
    throw new Error(
      `bun test was stopped after ${LIST_LIMIT / 1000} s before it listed the test files of ${root}; run the test command itself to see more.`,
    )
  }
  let { signal, code } = outcome
  let files = new Set(outcome.records.map(({ file }) => file))
  if (code === 0 && files.size > 0) {
    return [...files]
  }
  let [line] = ERROR_LINE.exec(stripVTControlCharacters(outcome.printed)) ?? []
  if (line !== undefined || signal !== null || files.size > 0) {
    let how =
      signal === null ? `exited with code ${code}` : `was stopped by ${signal}`
    let cause = line === undefined ? '' : `: ${line}`
    throw new Error(
      `bun test ${how} before it listed the test files of ${root}${cause}; run the test command itself to see more.`,
    )
  }
  let words = flags.files.length > 0 ? ` for ${flags.files.join(' ')}` : ''
  throw new Error(
    `bun test finds no test files in ${root}${words}; add a test, fix the test script or set the bun adapter's command option.`,
  )
}
