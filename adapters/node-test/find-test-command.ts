import type { NodeTestCommand } from './types/node-test-command'

import {
  findTestScriptCommand,
  readTestScripts,
} from '../shared/read-test-scripts'
import { findChainCommand } from '../shared/find-chain-command'
import { expandCommandWords } from './expand-command-words'
import { findCommandProblem } from './find-command-problem'
import { createWarning } from '../shared/create-warning'
import { parseCommandLine } from './parse-command-line'
import { resolveCommand } from './resolve-command'
import { getShellRules } from './get-shell-rules'
import { KEPT } from '../shared/kept'

/**
 * A glob or a list in braces that quotes do not keep.
 */
const EXPANDED = /(?<!\0)[*?[{]/u

/**
 * Finds the command a project runs node:test with: the given command, else the
 * first command that the test scripts of `package.json` run
 * (`findTestScriptCommand`) and that runs node:test (`resolveCommand`), with
 * the variables the script exports before it, else plain `node --test`, with a
 * warning when there is a test script, since then none of them runs node:test
 * in a way that can be read. The shell that runs the scripts decides how a
 * command reads, the given one too (`parseCommandLine`), and what its globs
 * hand over (`expandCommandWords`), so that a glob without quotes after a flag
 * gives the flag one path and the others to node:test, as in the project's own
 * run. What keeps mootant from knowing the test files of the command comes with
 * it (`findCommandProblem`), as the options can still name them.
 *
 * @param root - Project root, with the `package.json` of the scripts.
 * @param command - Test command the options give, or undefined to read the
 *   scripts.
 * @param shell - Name of the shell that runs the scripts (`findScriptShell`).
 * @returns Tool, flags, files, variables and warnings of the command; what can
 *   give it files, as written before the shell expands it: the words that name
 *   them and every glob, as a flag takes only the first path of one; and a
 *   sentence that tells why the files cannot be known, or null.
 * @throws {Error} When the given command does not run node:test, or the
 *   expanded globs of the command keep it from doing so.
 */
export async function findTestCommand(
  root: string,
  command: undefined | string,
  shell: string,
): Promise<{ problem: string | null; written: string[] } & NodeTestCommand> {
  let rules = getShellRules(shell)
  /**
   * Splits a command line as the shell does.
   *
   * @param text - Command line.
   * @returns Words of each simple command, marked.
   */
  function parse(text: string): string[][] {
    return parseCommandLine(text, rules)
  }
  /**
   * Takes a simple command that runs node:test.
   *
   * @param words - Words of the command.
   * @param exported - `NAME=value` words of each `export` before it.
   * @param before - Words of each command before it.
   * @returns All of these with what can give it files, or null for any other
   *   command.
   */
  function take(
    words: readonly string[],
    exported: readonly (readonly string[])[],
    before: readonly (readonly string[])[],
  ): {
    exported: readonly (readonly string[])[]
    before: readonly (readonly string[])[]
    words: readonly string[]
    written: string[]
  } | null {
    let taken = resolveCommand(words, exported)
    if (taken === null) {
      return null
    }
    let globs = words.filter(word => EXPANDED.test(word))
    let written = [...new Set([...taken.files, ...globs])]
    return { exported, written, before, words }
  }
  let found =
    command === undefined ?
      await findTestScriptCommand(root, take, parse)
    : findChainCommand(parse(command), take)
  if (found !== null) {
    let words = await expandCommandWords(found.words, rules, root)
    let resolved = resolveCommand(words, found.exported)
    if (resolved === null) {
      throw new Error(
        `Once ${shell} has expanded its globs, the test command does not run node:test: ${words.join(' ').replaceAll(KEPT, '')}; quote the globs or set the node-test adapter's command option.`,
      )
    }
    let place = { rules, shell, root }
    return {
      ...resolved,
      problem: findCommandProblem(resolved.files, found.before, place),
      written: found.written.map(file => file.replaceAll(KEPT, '')),
      files: resolved.files.map(file => file.replaceAll(KEPT, '')),
    }
  }
  if (command !== undefined) {
    throw new Error(
      `The command "${command}" does not run node:test; give one such as "node --test", "tsx --test", "bnt" or "borp".`,
    )
  }
  let scripts = await readTestScripts(root)
  return {
    diagnostics:
      scripts.length > 0 ?
        [
          createWarning(
            "mootant cannot read how the test scripts run node:test, so it runs plain node --test; set the node-test adapter's command option to the node:test command.",
          ),
        ]
      : [],
    flags: [['--test']],
    problem: null,
    tool: 'node',
    written: [],
    files: [],
    env: {},
  }
}
