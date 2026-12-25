/* Cspell:words EFTYPE */

import { writeFileSync, readFileSync } from 'node:fs'
import path from 'node:path'

import type {
  BunRuntimeRecord,
  BunConfigRecord,
  BunHelperRecord,
} from './types/bun-helper-record'
import type { BunHelperRequest } from './types/bun-helper-request'
import type { BunSessionStart } from './types/bun-session-start'
import type { BunAnswer } from './types/bun-answer'
import type { BunFlags } from './types/bun-flags'

import { getErrorMessage } from '../shared/get-error-message'
import { getChildPath } from './get-child-path'
import { askBun } from './ask-bun'

/**
 * Milliseconds the helper may take.
 */
const HELPER_LIMIT = 30_000

/**
 * First minor version of Bun 1 that has what mootant's preload needs.
 */
const FIRST_MINOR = 5

/**
 * Flags by which Bun finds another file for the name of a module.
 */
const FINDING_FLAG =
  /^--(?:conditions|extension-order|main-fields|preserve-symlinks(?:-main)?|tsconfig-override)(?:=|$)/u

/**
 * What the npm package `bun` prints in place of running when its install script
 * did not put the binary there.
 */
const MISSING_BINARY = "Bun's postinstall script was not run"

/**
 * Codes of a file that the system cannot run: `ENOEXEC`, and on Windows
 * `EFTYPE`, which is `UNKNOWN` in Node.js 20.
 */
const NOT_RUNNABLE = new Set(['ENOEXEC', 'UNKNOWN', 'EFTYPE'])

/**
 * Text that stands in place of the binary until then: a script that prints
 * this, or nothing in the versions before.
 */
const STUB = new RegExp(`^$|${MISSING_BINARY}`, 'u')

/**
 * Line that says something, not the row of signs with which Bun starts the
 * report of a crash.
 */
const TELLING_LINE = /^[^\w\n]*\w.*$/mu

/**
 * Asks the project's Bun which one it is and what the project's config holds
 * (`readBunConfig`), in a process that runs nothing of the project: with an
 * empty config, without `.env` files and without installing packages, but with
 * the flags of the command that change where Bun finds the modules to preload.
 * It runs in the project root, since the shim of a version manager picks the
 * Bun of the folder it starts in.
 *
 * @param start - What the start of the session has so far.
 * @param bun - Path of the binary, or of a shim.
 * @param flags - What the test command names: its config file, or null for
 *   `bunfig.toml` of the root, which may be missing, the modules to preload, as
 *   written, and the flags that every test process gets.
 * @returns What Bun told of itself and of the config.
 * @throws {Error} When the binary does not answer, is too old, or cannot read
 *   the config.
 * @throws The reason of the context's signal once it aborted.
 */
export async function askHelper(
  start: BunSessionStart,
  bun: string,
  flags: Pick<BunFlags, 'preloads' | 'before' | 'config' | 'after'>,
): Promise<{ runtime: BunRuntimeRecord; config: BunConfigRecord }> {
  let { directory, context } = start
  let empty = path.join(directory, 'empty.toml')
  writeFileSync(empty, '')
  let request: BunHelperRequest = {
    config: path.resolve(context.root, flags.config ?? 'bunfig.toml'),
    out: path.join(directory, 'helper.jsonl'),
    optional: flags.config === null,
    modules: flags.preloads,
    root: context.root,
  }
  let answer: BunAnswer<BunHelperRecord>
  try {
    answer = await askBun<BunHelperRecord>(start, {
      args: [
        '--no-install',
        '--no-env-file',
        `--config=${empty}`,
        ...[...flags.before, ...flags.after].filter(flag =>
          FINDING_FLAG.test(flag),
        ),
        getChildPath('helper'),
        JSON.stringify(request),
      ],
      limit: HELPER_LIMIT,
      out: request.out,
      bun,
    })
  } catch (error) {
    context.signal?.throwIfAborted()
    throw new Error(
      isStub(bun, error) ?
        describeStub(bun)
      : describeSilence(bun, getErrorMessage(error)),
      { cause: error },
    )
  }
  let { records, printed } = answer
  let runtime = records.find(record => record.kind === 'runtime')
  if (runtime !== undefined && isTooOld(runtime.version)) {
    throw new Error(
      `mootant runs Bun 1.5 or later, but ${bun} is Bun ${runtime.version}; update the bun package if that file lies in node_modules, else Bun itself.`,
    )
  }
  let failed = records.find(record => record.kind === 'failed')
  if (failed !== undefined) {
    throw new Error(
      `mootant cannot read ${request.config}: ${failed.message}; run the test command itself to see what Bun says of it.`,
    )
  }
  let config = records.find(record => record.kind === 'config')
  if (runtime !== undefined && config !== undefined) {
    return { runtime, config }
  }
  if (printed.includes(MISSING_BINARY)) {
    throw new Error(describeStub(bun))
  }
  let [line] = TELLING_LINE.exec(printed) ?? []
  let cause = line ?? 'it ended without an answer'
  if (answer.hung) {
    cause = `it was stopped after ${HELPER_LIMIT / 1000} s`
  } else if (answer.signal !== null) {
    let rest = line === undefined ? '' : `: ${line}`
    cause = `it was stopped by ${answer.signal}${rest}`
  }
  throw new Error(describeSilence(bun, cause))
}

/**
 * Names a binary that is not there yet.
 *
 * @param bun - Path of the script in its place, or of a shim that runs it.
 * @returns The sentence.
 */
function describeStub(bun: string): string {
  return `The bun package behind ${bun} has no binary, since its install script did not run; run npm rebuild bun, or allow that script and install again.`
}

/**
 * Tells whether a binary that cannot start is the file which the npm package
 * `bun` has in place of one until its install script runs. A shell runs it all
 * the same, as the shims of pnpm do, but it has no `#!` line for the system,
 * and on Windows it is no program at all.
 *
 * @param bun - Path of the binary.
 * @param error - Why it cannot start.
 * @returns Whether it is that file.
 */
function isStub(bun: string, error: unknown): boolean {
  return (
    NOT_RUNNABLE.has((error as NodeJS.ErrnoException).code!) &&
    STUB.test(readFileSync(bun, 'latin1'))
  )
}

/**
 * Tells whether a version of Bun comes before the first that mootant runs.
 *
 * @param version - Version, such as `1.5.0`.
 * @returns Whether it is too old.
 */
function isTooOld(version: string): boolean {
  let [major = 0, minor = 0] = version.split('.').map(Number)
  return major < 1 || (major === 1 && minor < FIRST_MINOR)
}

/**
 * Names a binary that did not answer.
 *
 * @param bun - Path of the binary.
 * @param reason - Why it did not, as far as known.
 * @returns The sentence.
 */
function describeSilence(bun: string, reason: string): string {
  return `${bun} did not start mootant's helper: ${reason}; run the test command itself to see more.`
}
