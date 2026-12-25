/* Cspell:words getcompletes */

import { readFile } from 'node:fs/promises'
import path from 'node:path'

import { stripByteOrderMark } from '../../core/text/strip-byte-order-mark'
import { removeRedirects } from './remove-redirects'
import { parseCommand } from './parse-command'
import { ASSIGNMENT } from './assignment'
import { KEPT } from './kept'

/**
 * Names of the scripts a project runs its tests with: `test` and those named
 * like `test:unit`, `test-e2e` or `test_types`.
 */
const TEST_NAME = /^test(?:$|[-:_])/u

/**
 * Package managers that run a script of the package by its name.
 */
const MANAGERS = new Set(['pnpm', 'yarn', 'npm', 'bun'])

/**
 * Commands of Bun itself that win over a script of the same name, which only
 * `bun run` starts. Its `compile`, `check`, `lint` and `fmt` give way to one.
 */
const BUN_COMMANDS = new Set([
  'getcompletes',
  'patch-commit',
  'completions',
  'uninstall',
  'outdated',
  'discord',
  'upgrade',
  'install',
  'publish',
  'unlink',
  'create',
  'update',
  'remove',
  'dedupe',
  'deploy',
  'config',
  'logout',
  'whoami',
  'build',
  'patch',
  'audit',
  'prune',
  'cloud',
  'login',
  'init',
  'link',
  'repl',
  'test',
  'help',
  'exec',
  'info',
  'auth',
  'list',
  'bun',
  'add',
  'use',
  'why',
  'ci',
  'pm',
  'up',
  'rm',
  'x',
  'i',
  'c',
  'a',
  'r',
])

/**
 * Tools that run several scripts given by names or `*` patterns.
 */
const RUNNERS = new Set(['npm-run-all', 'run-s', 'run-p'])

/**
 * A word that sets variables for the binary of a command: `NAME=value` or
 * `cross-env`.
 */
const VARIABLE_WORD = /^(?:\w+=|cross-env$)/u

/**
 * A flag of Bun before the name of a script that runs the script of other
 * packages or of another folder, or gives it the variables of a file.
 */
const AWAY_FLAG = /^(?:--(?:cwd|env-file|filter|workspaces)(?:=|$)|-F)/u

/**
 * A flag that has `bun run` take every word after it for the name of a script,
 * a pattern of names, or else a command line, which a pattern of files becomes
 * as the shell puts their names in its place.
 */
const SEVERAL_FLAG = /^--(?:parallel|sequential)$/u

/**
 * A flag before the name of a script that takes the next word as its value.
 */
const SHELL_FLAG = '--shell'

/**
 * Whitespace between two words of a command.
 */
const WORD_GAP = /\s+/u

/**
 * A word in a pair of the same quotes, with the text between them.
 */
const QUOTED_WORD = /^(?<quote>["'])(?<text>.*)\k<quote>$/u

/**
 * Lists the scripts a project runs its tests with, the `test` script first,
 * then the other scripts named like `test:unit`, each with its chain: the words
 * of its simple commands (`parseCommand`), in order, where a command that runs
 * other scripts of the package, as `readTestScripts` finds them, gives way to
 * the chains of those scripts, and then to those of the command lines that `bun
 * run --parallel` takes beside them. Each variable that command sets for the
 * package manager or runner, as `NAME=value` or after `cross-env`, comes before
 * each of those chains as an `export` of its own, in order: the script inherits
 * the variables, as the shell's child does, so a `$NAME` inside it sees them,
 * and one `export` each keeps the shell's left-to-right reading of the
 * `NAME=value` words before a command. The words after `cross-env` are read the
 * same way, which the shell and cross-env do not: a `$NAME` there takes a value
 * set before it in the command, where the shell expands it first, and a quoted
 * one stays as written, where cross-env expands it. Like any `export` in the
 * chain of a script, they also reach the commands after that chain, where the
 * shell keeps them to the script's own child shell. The chain of a script with
 * a `cd` ends with one to the root, as the commands after the script go on
 * there. So a script that only sets variables, with `export` or alone, adds
 * nothing, its command's variables included. A script already being read along
 * the way adds nothing either, so scripts that run each other end. Words carry
 * `KEPT` before each character the shell keeps as written that it would read
 * otherwise; the commands are never run.
 *
 * @param root - Directory of the project's `package.json`.
 * @returns Name and chain of each test script, with the first script that a
 *   command of the chain passes arguments to, or null (`passed`), and with the
 *   first command whose scripts the chain does not tell rightly, or null
 *   (`misread`): every script it names is being read already, so it can only
 *   mean those of other packages, as `bun run --filter='*' test` in the script
 *   `test`, or a flag of Bun leads elsewhere; an empty list when the file is
 *   missing, broken or has no scripts.
 */
export async function readTestChains(root: string): Promise<
  {
    misread: string | null
    passed: string | null
    chain: string[][]
    name: string
  }[]
> {
  let scripts = await readScripts(root)
  let names = Object.keys(scripts)
  /**
   * Reads the chain of a command line.
   *
   * @param line - Command of a script, or a line that a command of it runs.
   * @param reading - Names of the scripts whose chains are being read, its own
   *   included.
   * @returns Words of its simple commands, those of the scripts and lines a
   *   command runs in its place, but for those that only set variables, the
   *   first script a command passes arguments to, or null, and the first
   *   command that is misread, or null.
   */
  function readChain(
    line: string,
    reading: readonly string[],
  ): { misread: string | null; passed: string | null; chain: string[][] } {
    let misread: string | null = null
    let passed: string | null = null
    let chain = parseCommand(line, KEPT).flatMap(words => {
      let found = findReferences(words, names)
      if (found.names.length + found.lines.length === 0) {
        return [words]
      }
      let fresh = found.names.filter(reference => !reading.includes(reference))
      if (found.away || fresh.length + found.lines.length === 0) {
        misread ??= words.join(' ').replaceAll(KEPT, '')
      }
      let exports = words
        .slice(0, found.start)
        .filter(word => word !== 'cross-env')
        .map(word => ['export', word])
      return [
        ...fresh.map(name => readChain(scripts[name]!, [...reading, name])),
        ...found.lines.map(inner => readChain(inner, reading)),
      ].flatMap(read => {
        passed ??= found.passes ? fresh[0]! : read.passed
        misread ??= read.misread
        let runs = read.chain.some(
          command =>
            command[0] !== 'export' &&
            command.some(word => !ASSIGNMENT.test(word)),
        )
        let moves = read.chain.some(([first]) => first === 'cd')
        return runs ?
            [...exports, ...read.chain, ...(moves ? [['cd', root]] : [])]
          : []
      })
    })
    return { misread, passed, chain }
  }
  return listTestNames(names).map(name => ({
    ...readChain(scripts[name]!, [name]),
    name,
  }))
}

/**
 * Lists the commands of the scripts a project runs its tests with: the `test`
 * script first, then the other scripts named like `test:unit`, each followed by
 * the scripts it runs through a package manager (`pnpm run lint`, `npm test`,
 * `yarn unit`, `pnpm run /^test:/`) or through `npm-run-all`, `run-s` and
 * `run-p`, in the order they are found. Every script is listed once, so scripts
 * that run each other end. Commands are split on whitespace and on the shell's
 * `&&`, `||`, `;`, `|` and `&`; they are never run.
 *
 * @param root - Directory of the project's `package.json`.
 * @returns Commands of the test scripts, or an empty list when the file is
 *   missing, broken or has no scripts.
 */
export async function readTestScripts(root: string): Promise<string[]> {
  let scripts = await readScripts(root)
  let names = Object.keys(scripts)
  let queue = listTestNames(names)
  let seen = new Set(queue)
  let commands: string[] = []
  while (queue.length > 0) {
    let command = scripts[queue.shift()!]!
    commands.push(command)
    for (let name of listReferences(command, names)) {
      if (!seen.has(name)) {
        seen.add(name)
        queue.push(name)
      }
    }
  }
  return commands
}

/**
 * Finds the scripts one simple command runs, and what it hands them.
 *
 * @param marked - Words of the command, without quotes, with what they keep
 *   marked or not.
 * @param names - Names of every script of the package.
 * @returns Names of the scripts it runs, in the order of the command; the
 *   command lines it runs beside them (`lines`); the place of its binary, after
 *   the words that set variables for it (`start`); whether a flag of Bun makes
 *   it run them elsewhere or otherwise (`away`); and whether it passes the
 *   scripts arguments (`passes`): for pnpm, yarn and bun any word after the
 *   script's name, for npm a word after `--` or one after the name that does
 *   not start with `-`, since npm 7 and later keep such flags to themselves,
 *   and for `npm-run-all`, `run-s` and `run-p` a word after `--`; redirects and
 *   their targets do not count, since the shell takes them
 *   (`removeRedirects`).
 */
function findReferences(
  marked: readonly string[],
  names: readonly string[],
): {
  passes: boolean
  names: string[]
  lines: string[]
  start: number
  away: boolean
} {
  let words = marked.map(word => word.replaceAll(KEPT, ''))
  let [start = 0, ...rest] = words.flatMap((word, index) =>
    VARIABLE_WORD.test(word) ? [] : [index],
  )
  let tool = words[start]!
  let targets = rest.filter(
    index => !words[index]!.startsWith('-') && words[index - 1] !== SHELL_FLAG,
  )
  if (tool === 'bun' && BUN_COMMANDS.has(words[targets[0]!]!)) {
    return { passes: false, away: false, names: [], lines: [], start }
  }
  let patterns: (RegExp | null)[] = []
  let lines: string[] = []
  let passes = false
  let away = false
  if (MANAGERS.has(tool)) {
    let target =
      targets[['run-script', 'run'].includes(words[targets[0]!]!) ? 1 : 0]
    if (target !== undefined) {
      let script = words[target]!
      let flags = tool === 'bun' ? words.slice(start, target) : []
      away = flags.some(word => AWAY_FLAG.test(word))
      let after = removeRedirects(marked.slice(target + 1))
      let end = after.indexOf('--')
      if (!away && flags.some(word => SEVERAL_FLAG.test(word))) {
        for (let word of [script, ...after]) {
          let name = word.replaceAll(KEPT, '')
          let source = name.split('*').map(escape).join('.*')
          let pattern = new RegExp(`^${source}$`, 'u')
          patterns.push(pattern)
          if (names.every(own => !pattern.test(own))) {
            lines.push(name)
          }
        }
      } else {
        patterns.push(toPattern(script === 't' ? 'test' : script))
        passes =
          tool === 'npm' ?
            (end !== -1 && end < after.length - 1) ||
            after.some(word => !word.startsWith('-'))
          : after.length > 0
      }
    }
  } else if (RUNNERS.has(tool)) {
    for (let target of targets) {
      let source = words[target]!.split('*').map(escape).join('[^:]*')
      patterns.push(new RegExp(`^${source}$`, 'u'))
    }
    let end = words.indexOf('--')
    passes = end !== -1 && removeRedirects(marked.slice(end + 1)).length > 0
  }
  return {
    names: patterns.flatMap(pattern =>
      names.filter(name => pattern?.test(name)),
    ),
    passes,
    lines,
    start,
    away,
  }
}

/**
 * Reads the scripts of a project's `package.json`, after the byte order mark
 * that may start it.
 *
 * @param root - Directory of the file.
 * @returns Command of each script by its name; none when the file is missing,
 *   broken or has no scripts.
 */
async function readScripts(root: string): Promise<Record<string, string>> {
  let scripts: Record<string, string> = {}
  try {
    let manifest = JSON.parse(
      stripByteOrderMark(
        await readFile(path.join(root, 'package.json'), 'utf8'),
      ),
    ) as { scripts?: Record<string, unknown> }
    let entries = Object.entries(manifest.scripts ?? {})
    for (let [name, command] of entries) {
      if (typeof command === 'string') {
        scripts[name] = command
      }
    }
  } catch {
    return {}
  }
  return scripts
}

/**
 * Finds the scripts a command runs.
 *
 * @param command - Command of a script.
 * @param names - Names of every script of the package.
 * @returns Names of the scripts it runs, in the order of the command.
 */
function listReferences(command: string, names: readonly string[]): string[] {
  return command.split(/&&|\|\||[&;|]/u).flatMap(
    segment =>
      findReferences(
        segment
          .trim()
          .split(WORD_GAP)
          .map(word => word.replace(QUOTED_WORD, '$<text>')),
        names,
      ).names,
  )
}

/**
 * Turns the script argument of a package manager into a pattern of names: a
 * name, or a regular expression between slashes, as pnpm takes it.
 *
 * @param target - Argument after `run`, or the script name itself.
 * @returns Pattern that matches the names it runs, or null for an invalid
 *   regular expression, which runs nothing.
 */
function toPattern(target: string): RegExp | null {
  if (/^\/.+\/$/u.test(target)) {
    try {
      return new RegExp(target.slice(1, -1), 'u')
    } catch {
      return null
    }
  }
  return new RegExp(`^${escape(target)}$`, 'u')
}

/**
 * Picks the names of the test scripts, the `test` script first.
 *
 * @param names - Names of every script of the package, in its order.
 * @returns Names of the test scripts.
 */
function listTestNames(names: readonly string[]): string[] {
  return names
    .filter(name => TEST_NAME.test(name))
    .toSorted((a, b) => Number(b === 'test') - Number(a === 'test'))
}

/**
 * Escapes the characters of a text that have a meaning in a regular expression.
 *
 * @param text - Text to match literally.
 * @returns Source of a regular expression that matches the text.
 */
function escape(text: string): string {
  return text.replaceAll(/[$()*+.?[\\\]^{|}]/gu, String.raw`\$&`)
}
