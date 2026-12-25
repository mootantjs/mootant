import type { BunCommand } from './types/bun-command'
import type { BunFlags } from './types/bun-flags'

import { createWarning } from '../shared/create-warning'
import { VALUE_FLAGS } from './value-flags'
import { KEPT } from '../shared/kept'

/**
 * Long names of the short flags of `bun test`.
 */
const LONG_NAMES: Record<string, string> = {
  t: '--test-name-pattern',
  u: '--update-snapshots',
  r: '--preload',
  d: '--define',
  l: '--loader',
  c: '--config',
  p: '--print',
  e: '--eval',
}

/**
 * Flags left out without a word, as they only change the output or something
 * mootant decides itself: `--bail` skips every `afterAll`, and an inspector on
 * a fixed port fails the second process.
 */
const DROPPED =
  /^--(?:(?:coverage|cpu-prof|heap-prof|inspect|parallel|reporter|trace-event).*|bail|dots|(?:no-)?isolate|no-clear-screen|only-failures|pass-with-no-tests|randomize|seed|timings|update-timings|watch-kill-signal)$/u

/**
 * Flags left out with a warning, since a run of mootant cannot honour them.
 */
const IGNORED =
  /^--(?:aot.*|changed|check|hot|no-compile-function-source|rerun-each|runExternalCode|shard|watch)$/u

/**
 * What may stand between a short flag and its value in one word.
 */
const ASSIGNED = /^=/u

/**
 * A shell variable, whose value mootant cannot know, unless `KEPT` comes before
 * it.
 */
const SHELL_VARIABLE = /(?<!\0)\$[\w*@{]/u

/**
 * Sorts the words of a `bun test` command, each flag with the value it takes,
 * as the next word or after `=`: the modules of `--preload`, `--require` and
 * `--import` in the order Bun loads them, the config file, the folder, what
 * chooses the test files, and the flags every test process runs with, on their
 * side of the word `test`. A kept flag carries its value after `=`, so it is
 * one word. Flags that only change the output, or what mootant decides itself,
 * are left out, and those that ask for another kind of run too, with a warning,
 * as is a word with a shell variable in it, with the flag whose value it is. An
 * unknown flag stays as written: Bun ignores a long one and stops on a short
 * one.
 *
 * @param command - Words before and after `test`, without redirects and with
 *   what they keep marked.
 * @returns The sorted words, without marks.
 */
export function sortBunFlags(
  command: Pick<BunCommand, 'before' | 'after'>,
): BunFlags {
  let modules: Record<string, string[]> = {
    '--preload': [],
    '--require': [],
    '--import': [],
  }
  let sorted: BunFlags = {
    isolation: null,
    diagnostics: [],
    parallel: false,
    processes: null,
    config: null,
    folder: null,
    preloads: [],
    choice: [],
    before: [],
    after: [],
    files: [],
  }
  let flags = (['before', 'after'] as const).flatMap(side =>
    listFlags(command[side]).map(flag => ({ ...flag, side })),
  )
  for (let { value, name, side } of flags) {
    let given = value?.replaceAll(KEPT, '') ?? null
    if (value !== null && SHELL_VARIABLE.test(value)) {
      sorted.diagnostics.push(
        createWarning(
          `mootant ignores ${name === null ? given : `${name} ${given}`} of bun test.`,
        ),
      )
      continue
    }
    if (name === null) {
      sorted.files.push(given!)
    } else if (Object.hasOwn(modules, name)) {
      modules[name]!.push(given!)
    } else if (name === '--config') {
      sorted.config = given === '' ? null : given
    } else if (name === '--cwd') {
      sorted.folder = given
    } else if (['--path-ignore-patterns', '--files-from'].includes(name)) {
      sorted.choice.push(`${name}=${given!}`)
    } else if (name === '--update-snapshots') {
      sorted.diagnostics.push(
        createWarning(
          `mootant never writes snapshots, so it ignores ${name} of bun test.`,
        ),
      )
    } else if (IGNORED.test(name)) {
      sorted.diagnostics.push(
        createWarning(`mootant ignores ${name} of bun test.`),
      )
    } else if (DROPPED.test(name)) {
      if (name === '--parallel') {
        sorted.processes = Number.parseInt(given ?? '') || null
        sorted.parallel = true
      }
    } else {
      sorted[side].push(given === null ? name : `${name}=${given}`)
    }
  }
  sorted.preloads = Object.values(modules).flat()
  sorted.isolation = getIsolation(flags)
  return sorted
}

/**
 * Lists the flags and the other words of one side of the command, as Bun's
 * parser reads them: a flag takes its value after `=`, or as the next word when
 * it has to have one; short flags may stand together, the last with its value;
 * and after `--` no word is a flag.
 *
 * @param words - Words of the side.
 * @returns Each flag by its long name with its value or null, and each other
 *   word as a value without a name, in order.
 */
function listFlags(
  words: readonly string[],
): { value: string | null; name: string | null }[] {
  let flags: { value: string | null; name: string | null }[] = []
  let rest = [...words]
  while (rest.length > 0) {
    let word = rest.shift()!
    if (word === '--') {
      flags.push(...rest.map(value => ({ name: null, value })))
      break
    }
    if (word === '-' || !word.startsWith('-')) {
      flags.push({ value: word, name: null })
      continue
    }
    if (!word.startsWith('--')) {
      rest.unshift(...splitShortFlags(word))
      word = rest.shift()!
    }
    let [start = '', ...assigned] = word.split('=')
    let name = start.replaceAll(KEPT, '')
    let value = assigned.length > 0 ? assigned.join('=') : null
    if (value === null && VALUE_FLAGS.has(name)) {
      value = rest.shift() ?? ''
    }
    flags.push({ value, name })
  }
  return flags
}

/**
 * Splits short flags that stand together, such as `-ut`, into long ones. A flag
 * that takes a value ends them, and what follows it in the word is its value;
 * `-c` takes one only after `=`, and Bun drops any other rest of its word.
 *
 * @param word - Word that starts with one dash.
 * @returns Long flags, the last with its value after `=` when the word has it;
 *   a flag without a long name stays short.
 */
function splitShortFlags(word: string): string[] {
  let flags: string[] = []
  for (let index = 1; index < word.length; index += 1) {
    let letter = word[index]!
    let name = LONG_NAMES[letter] ?? `-${letter}`
    let after = word.slice(index + 1)
    if (after !== '' && (VALUE_FLAGS.has(name) || after.startsWith('='))) {
      return [...flags, `${name}=${after.replace(ASSIGNED, '')}`]
    }
    flags.push(name)
    if (name === '--config') {
      return flags
    }
  }
  return flags
}

/**
 * Tells how Bun would run several test files in one process: `--isolate` and
 * `--parallel` isolate them from each other, unless `--no-isolate` stands
 * anywhere. `--isolate=modules` keeps their one global object and loads only
 * the modules of each file afresh.
 *
 * @param flags - Flags of the command.
 * @returns The flag that does the same without `--parallel`, or null when the
 *   files are not isolated.
 */
function getIsolation(
  flags: readonly { value: string | null; name: string | null }[],
): string | null {
  let names = new Set(flags.map(({ name }) => name))
  let isolate = flags.findLast(({ name }) => name === '--isolate')
  if (
    names.has('--no-isolate') ||
    (isolate === undefined && !names.has('--parallel'))
  ) {
    return null
  }
  return isolate?.value === 'modules' ? '--isolate=modules' : '--isolate'
}
