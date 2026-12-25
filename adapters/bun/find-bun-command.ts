import path from 'node:path'

import type { BunCommand } from './types/bun-command'

import { readCommandPrefix } from '../shared/read-command-prefix'
import { getDisplayPath } from '../../core/run/get-display-path'
import { removeRedirects } from '../shared/remove-redirects'
import { readTestChains } from '../shared/read-test-scripts'
import { listScriptFolders } from './list-script-folders'
import { createWarning } from '../shared/create-warning'
import { expandBraces } from '../shared/expand-braces'
import { parseCommand } from '../shared/parse-command'
import { expandGlob } from '../shared/expand-glob'
import { ASSIGNMENT } from '../shared/assignment'
import { sortBunFlags } from './sort-bun-flags'
import { readBunCall } from './read-bun-call'
import { joinNames } from './join-names'
import { KEPT } from '../shared/kept'

/**
 * A `$(` or a backtick that starts a command substitution, unless `KEPT` comes
 * before it, or a `<(` or `>(` that starts a word, a process substitution under
 * bash.
 */
const SUBSTITUTION = /(?<!\0)(?:\$\(|`|^[<>]\()/u

/**
 * Separator of a path, without which a word names a command.
 */
const SEPARATOR = /[/\\]/u

/**
 * What the commands of a chain run.
 */
interface BunChain {
  /**
   * What stops a start besides the calls: what another command runs, for Bun
   * with its words up to the command, `NAME=` of a variable set alone, which
   * the shell hands on only under an exported name, `export` with its option,
   * or a word of a call with a command or process substitution; undefined when
   * there is none.
   */
  other: undefined | string

  /**
   * Calls of `bun test`, their words still marked.
   */
  calls: BunCommand[]

  /**
   * Absolute path of the folder the first call runs in, which a `cd` before it
   * or its own `--cwd` can lead away from the root.
   */
  folder: string
}

/**
 * Finds the call of `bun test` a project runs its tests with: the given
 * command, else the first test script, in the order of `readTestChains`, whose
 * chain calls it (`readBunCall`). That command may hold one call and nothing
 * else but `cd` and `export` without options, the call has to run in the root,
 * its words may hold no command or process substitution, and the chosen test
 * script passes no arguments to the scripts it runs, since package managers
 * hand them on by rules of their own. The words of the call are those that the
 * shell gives Bun (`expandCall`). A warning tells when the first test script
 * holds no such call, since a later one may run only a few of the tests. When
 * no test script calls `bun test`, the scripts of the folders below decide:
 * with a call there (`listScriptFolders`) the start stops and names them, else
 * the call is plain `bun test`, with a warning when the root has test scripts.
 *
 * @param root - Project root, with the `package.json` of the scripts.
 * @param command - Test command the options give, or undefined to read the
 *   scripts.
 * @returns The call, its words with what they keep marked.
 * @throws {Error} When the command or the chosen test script runs anything
 *   besides one call in the root, a script of other packages too, when the
 *   script passes arguments to another one, or when only scripts of folders
 *   below the root call `bun test`.
 */
export async function findBunCommand(
  root: string,
  command: undefined | string,
): Promise<BunCommand> {
  if (command !== undefined) {
    let { folder, calls, other } = readChain(parseCommand(command, KEPT), root)
    let [call, ...more] = calls
    if (call !== undefined) {
      checkFolder(folder, root)
    }
    if (call === undefined || other !== undefined || more.length > 0) {
      throw new Error(
        `The command option of the bun adapter must run bun test and nothing else: ${command}.`,
      )
    }
    return expandCall(call, root)
  }
  let scripts = await readTestChains(root)
  for (let { misread, passed, chain, name } of scripts) {
    let { folder, calls, other } = readChain(chain, root)
    let [call, ...more] = calls
    if (call === undefined) {
      continue
    }
    checkFolder(folder, root)
    if (passed !== null) {
      throw new Error(
        `The test script ${name} of ${root} passes arguments to the script ${passed}; set the bun adapter's command option to the bun test command.`,
      )
    }
    if (more.length > 0) {
      throw new Error(
        `The test script ${name} of ${root} runs bun test ${calls.length} times; set the bun adapter's command option to the bun test command to mutate against.`,
      )
    }
    let besides = other ?? misread
    if (besides !== null) {
      throw new Error(
        `The test script ${name} of ${root} runs ${besides} besides bun test; set the bun adapter's command option to the bun test command alone.`,
      )
    }
    let diagnostics = [...call.diagnostics]
    let first = scripts[0]!.name
    if (name !== first) {
      diagnostics.push(
        createWarning(
          `mootant finds no call of bun test in the test script ${first}, so it runs the tests of the script ${name}; set the bun adapter's command option to run others.`,
        ),
      )
    }
    return expandCall({ ...call, diagnostics }, root)
  }
  let folders = await listScriptFolders(root)
  if (folders.length > 0) {
    throw new Error(
      `mootant finds no call of bun test in the test scripts of ${root}, only in those of ${joinNames(folders)}; run mootant in such a folder, with a configuration file of its own there, or set the bun adapter's command option.`,
    )
  }
  return {
    diagnostics:
      scripts.length > 0 ?
        [
          createWarning(
            "mootant cannot read how the test scripts run Bun, so it runs plain bun test; set the bun adapter's command option to the bun test command.",
          ),
        ]
      : [],
    binary: 'bun',
    before: [],
    after: [],
    env: {},
  }
}

/**
 * Reads the commands of a chain: each `export` hands the commands after it its
 * `NAME=value` words, each `cd` before the first call leads on from the folder
 * before it, and the others are calls of `bun test` (`readBunCall`) or not. The
 * path of a binary starts from the folder of the shell, the tests from the one
 * that `--cwd` gives.
 *
 * @param chain - Words of the simple commands, in order, with what they keep
 *   marked.
 * @param root - Directory the chain starts in.
 * @returns The calls, the folder of the first one, and what else runs.
 */
function readChain(
  chain: readonly (readonly string[])[],
  root: string,
): BunChain {
  let exported: string[][] = []
  let calls: BunCommand[] = []
  let other: undefined | string
  let folder = root
  for (let words of chain) {
    let [first = '', second = '~'] = words.map(word =>
      word.replaceAll(KEPT, ''),
    )
    if (first === 'export') {
      let option = words.find(word => word.startsWith('-'))
      if (option !== undefined) {
        other ??= `export ${option.replaceAll(KEPT, '')}`
      }
      exported.push(words.slice(1).filter(word => word.includes('=')))
      continue
    }
    if (first === 'cd') {
      if (calls.length === 0) {
        folder = path.resolve(folder, second)
      }
      continue
    }
    let call = readBunCall(words, exported)
    if (call === null) {
      other ??= nameCommand(words).replaceAll(KEPT, '')
    } else {
      let { binary } = call
      calls.push({
        ...call,
        binary: SEPARATOR.test(binary) ? path.resolve(folder, binary) : binary,
      })
      if (calls.length === 1) {
        folder = path.resolve(folder, sortBunFlags(call).folder ?? '')
      }
      other ??= [...call.before, ...call.after]
        .find(word => SUBSTITUTION.test(word))
        ?.replaceAll(KEPT, '')
    }
  }
  return { folder, calls, other }
}

/**
 * Gives a call its words as the shell hands them to Bun: without redirects and
 * their targets (`removeRedirects`), with a word for each member of a list in
 * braces, as bash expands it, which runs the scripts of `bun run`, and so does
 * `sh` on macOS, and with the paths that a glob matches (`expandGlob`), so that
 * of a glob after a flag the flag gets the first path and Bun the others.
 *
 * @param call - Call with its words still marked.
 * @param root - Directory the command runs in.
 * @returns The call with the words that Bun gets, still marked.
 */
async function expandCall(call: BunCommand, root: string): Promise<BunCommand> {
  let [before, after] = await Promise.all([
    expand(call.before),
    expand(removeRedirects(call.after)),
  ])

  /**
   * Expands words, first their lists in braces, then their globs.
   *
   * @param words - Words of one side of the call.
   * @returns The words that the shell makes of them.
   */
  async function expand(words: readonly string[]): Promise<string[]> {
    let expanded = await Promise.all(
      words
        .flatMap(word => [...new Set(expandBraces(word))])
        .map(word => expandGlob(word, root)),
    )
    return expanded.flat()
  }

  return { ...call, before, after }
}

/**
 * Names what a simple command runs, for the sentence that stops the start.
 *
 * @param words - Words of a command that is no call of `bun test`.
 * @returns Its binary, for Bun with the words up to its command, or the name of
 *   the variable it sets.
 */
function nameCommand(words: readonly string[]): string {
  let prefix = readCommandPrefix(words)
  if (prefix?.name === 'bun') {
    let index = prefix.rest.findIndex(word => !word.startsWith('-'))
    return ['bun', ...prefix.rest.slice(0, index + 1)].join(' ')
  }
  return (
    prefix?.name ??
    words.find(word => !ASSIGNMENT.test(word)) ??
    ASSIGNMENT.exec(words[0]!)![0]
  )
}

/**
 * Stops the start when the tests run in another folder, where Bun would find
 * another config, other `.env` files and another `tsconfig.json`.
 *
 * @param folder - Absolute path of the folder the call runs in.
 * @param root - Project root.
 * @throws {Error} When they are not the same.
 */
function checkFolder(folder: string, root: string): void {
  if (folder !== root) {
    throw new Error(
      `The bun test command runs in ${getDisplayPath(folder, root)}; run mootant in that folder, with a configuration file of its own there, or set the bun adapter's command option to a bun test command that runs in the root.`,
    )
  }
}
