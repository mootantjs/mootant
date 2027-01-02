import { setImmediate as nextTurn } from 'node:timers/promises'
import { existsSync } from 'node:fs'
import path from 'node:path'

import type { CheckedText, TypeChecker } from './create-type-checker'
import type { FileMutants } from '../../types/mutant/file-mutants'
import type { MutantResult } from '../../types/run/mutant-result'
import type { Diagnostic } from '../../types/mutant/diagnostic'
import type { RunResult } from '../../types/run/run-result'
import type { RunEvent } from '../../types/run/run-event'
import type { Mutant } from '../../types/mutant/mutant'

import { findTypeArgumentEnds } from '../instrument/find-type-argument-ends'
import { findStatementStarts } from '../instrument/find-statement-starts'
import { findJsxBraceStarts } from '../instrument/find-jsx-brace-starts'
import { getParserOptions } from '../parser/get-parser-options'
import { findConstantPlaces } from './find-constant-places'
import { writeCheckedTexts } from './write-checked-texts'
import { countStatuses } from '../run/count-statuses'
import { parseSource } from '../parser/parse-source'
import { loadTypescript } from './load-typescript'
import { pluralize } from '../text/pluralize'

/**
 * Replacements that may cut off code that TypeScript still reads as reached,
 * unless they stand in a place `findConstantPlaces` finds.
 */
const CONSTANTS = new Set(['false', 'true'])

/**
 * What the run gives the type check.
 */
interface CheckContext {
  /**
   * Passes an event of the run on.
   *
   * @param event - Event to pass on.
   */
  report(event: RunEvent): void

  /**
   * Signal of the run: once aborted, no more survivors are checked.
   */
  signal: AbortSignal

  /**
   * Project root, where `tsconfig.json` and `typescript` are looked for.
   */
  root: string
}

/**
 * Survivors the type check left unchecked as TypeScript failed.
 */
interface Failure {
  /**
   * Message of the first error TypeScript threw.
   */
  message: string

  /**
   * Survivors left unchecked.
   */
  count: number
}

/**
 * Checks the types of the survivors of a run in TypeScript files: with the
 * project's `typescript` (`loadTypescript`) and a checker of the program of the
 * `tsconfig.json` of the project root (`TypeChecker`), each survivor's file is
 * checked with its mutant applied, as the tests ran it and as reports show it
 * (`writeCheckedTexts`). A survivor whose file has a type error in both forms
 * ends with `CompileError`, its `message` the first error of the form reports
 * show; a form with a syntax error tells nothing, so it keeps such a survivor.
 * Only files of the program that have no error as they are, also in code that
 * is never reached, get checked, so every error is one the mutant adds, and
 * errors in code a mutant cuts off do not count, as it never runs. Survivors in
 * other files, in component files, in the right operand of a lone `>`, where
 * the switch keeps the mutant from reading as type arguments in a way no text
 * form can, and those that put `true` or `false` where TypeScript may read the
 * code they cut off as reached (`findConstantPlaces`), keep their status.
 * Without such survivors or without `tsconfig.json`, nothing is loaded; when
 * `typescript` cannot be used, or fails on a file, a `typecheck-skipped`
 * warning tells how many survivors were not checked. The check runs after the
 * verdicts are cached, so its results never are, as the declarations they
 * depend on are not in the keys of the cache. Before each file and each change
 * it checks, and after the last, it gives way to other tasks, such as the
 * handling of a signal; once the signal aborted, it throws the signal's reason,
 * as the calls to the test runner do (`guardSession`). A `typecheck-start`
 * event comes before the first survivor, and a `verdicts` event after the check
 * when it found any.
 *
 * @param result - Result of the run, with its verdicts decided.
 * @param context - Events, signal and root of the run.
 * @returns The result with the found survivors turned into `CompileError`, the
 *   warning and the time of the check, or the result itself without survivors
 *   in TypeScript files or without `tsconfig.json`.
 * @throws The reason of the signal of the run, once it aborted.
 */
export async function checkSurvivorTypes(
  result: RunResult,
  context: CheckContext,
): Promise<RunResult> {
  let files = new Map(result.files.map(file => [file.file, file]))
  let groups = new Map<FileMutants, MutantResult[]>()
  let total = 0
  for (let verdict of result.results) {
    let language = getParserOptions(verdict.mutant.file)?.lang
    if (
      verdict.status === 'Survived' &&
      (language === 'ts' || language === 'tsx')
    ) {
      let file = files.get(verdict.mutant.file)!
      let group = groups.get(file) ?? []
      groups.set(file, group)
      group.push(verdict)
      total += 1
    }
  }
  let config = path.join(context.root, 'tsconfig.json')
  if (total === 0 || !existsSync(config)) {
    return result
  }
  context.signal.throwIfAborted()
  let started = performance.now()
  let found = new Map<string, string>()
  let diagnostics: Diagnostic[] = []
  let loaded = await loadTypescript(context.root)
  await giveWay(context.signal)
  if ('problem' in loaded) {
    diagnostics.push(describeSkip(total, loaded.problem))
  } else {
    let failure = await checkProgram(
      loaded.createChecker,
      { config, groups, found, total },
      context,
    )
    await giveWay(context.signal)
    if (failure !== null) {
      diagnostics.push(
        describeSkip(failure.count, `TypeScript failed: ${failure.message}`),
      )
    }
  }
  let spent = performance.now() - started
  let results = result.results.map(verdict => {
    let message = found.get(verdict.mutant.id)
    return message === undefined ? verdict : (
        { ...verdict, status: 'CompileError' as const, message }
      )
  })
  if (found.size > 0) {
    let counts = countStatuses(results)
    context.report({
      survived: counts.Survived,
      timeout: counts.Timeout,
      killed: counts.Killed,
      error: counts.Error,
      kind: 'verdicts',
    })
  }
  return {
    ...result,
    timing: {
      ...result.timing,
      total: result.timing.total + spent,
      typecheck: spent,
    },
    diagnostics: [...result.diagnostics, ...diagnostics],
    results,
  }
}

/**
 * Checks the survivors of every file, one file after another, with one checker
 * of the program of `tsconfig.json`, which it releases after them, also once
 * the run aborted.
 *
 * @param createChecker - Creates the checker of a program.
 * @param work - Configuration, survivors by file, their count, and the messages
 *   found so far by id.
 * @param work.config - Absolute path of `tsconfig.json`.
 * @param work.groups - Survivors by their file.
 * @param work.total - Count of the survivors.
 * @param work.found - First errors of the survivors found so far, by id, which
 *   gets those of every file.
 * @param context - Events and signal of the run.
 * @returns The survivors TypeScript left unchecked as it failed, or null when
 *   it did not fail.
 */
async function checkProgram(
  createChecker: (config: string) => TypeChecker,
  work: {
    groups: Map<FileMutants, MutantResult[]>
    found: Map<string, string>
    config: string
    total: number
  },
  context: CheckContext,
): Promise<Failure | null> {
  let checker: TypeChecker
  try {
    checker = createChecker(work.config)
  } catch (error) {
    return { message: readMessage(error), count: work.total }
  }
  try {
    context.report({ kind: 'typecheck-start', mutants: work.total })
    return await [...work.groups].reduce<Promise<Failure | null>>(
      async (previous, [file, verdicts]) => {
        let failure = await previous
        let left = await checkFile(
          checker,
          { found: work.found, verdicts, file },
          context,
        )
        return left === null ? failure : (
            {
              message: failure?.message ?? left.message,
              count: (failure?.count ?? 0) + left.count,
            }
          )
      },
      Promise.resolve(null),
    )
  } finally {
    checker.dispose()
  }
}

/**
 * Checks the survivors of one file, when it is in the program and has no error
 * as it is, and puts its text on disk back for the files after it. It first
 * gives way to other tasks, so files it cannot check do not hold up the
 * handling of a signal.
 *
 * @param checker - Checker of the program.
 * @param work - File, its survivors, and the messages found so far by id.
 * @param work.file - Listed file of the survivors.
 * @param work.verdicts - Survivors of the file, in canonical order.
 * @param work.found - First errors of the survivors found so far, by id, which
 *   gets those of the file.
 * @param context - Signal of the run.
 * @returns The survivors of the file TypeScript left unchecked as it failed, or
 *   null when it did not fail.
 * @throws The reason of the signal of the run, once it aborted.
 */
async function checkFile(
  checker: TypeChecker,
  work: {
    found: Map<string, string>
    verdicts: MutantResult[]
    file: FileMutants
  },
  context: CheckContext,
): Promise<Failure | null> {
  let { verdicts, found, file } = work
  await giveWay(context.signal)
  let name: string | null = null
  let done = 0
  try {
    name = checker.find(file.absolute)
    if (name === null || checker.check(name, file.source!).errors.length > 0) {
      return null
    }
    let readTypeError = createErrorReader(checker, name, file)
    await verdicts.reduce(async (previous, { mutant }) => {
      await previous
      await giveWay(context.signal)
      let error = readTypeError(mutant)
      if (error !== null) {
        found.set(mutant.id, error)
      }
      done += 1
    }, Promise.resolve())
    return null
  } catch (error) {
    return { count: verdicts.length - done, message: readMessage(error) }
  } finally {
    if (name !== null) {
      checker.restore(name)
    }
  }
}

/**
 * Prepares the reading of the type error a mutant adds to a file without
 * errors, in both forms of its text (`writeCheckedTexts`). A mutant in the
 * right operand of a lone `>`, where the switch keeps it from reading as type
 * arguments in a way no text form can, and a `true` or `false` where TypeScript
 * may read the code it cuts off as reached (`findConstantPlaces`), read as
 * having none.
 *
 * @param checker - Checker of the program.
 * @param name - Name of the file in the program.
 * @param file - Listed file, with its text.
 * @returns Reader of the first error that a mutant adds in both forms, or null
 *   when one form has none or does not parse.
 */
function createErrorReader(
  checker: TypeChecker,
  name: string,
  file: FileMutants,
): (mutant: Mutant) => string | null {
  let source = file.source!
  let parsed = parseSource(file.file, source)
  let places = {
    statementStarts: findStatementStarts(parsed),
    jsxBraceStarts: findJsxBraceStarts(parsed),
  }
  let typeArgumentEnds = findTypeArgumentEnds(parsed)
  let constantPlaces = findConstantPlaces(parsed)
  return mutant => {
    if (
      typeArgumentEnds.has(mutant.start) ||
      (CONSTANTS.has(mutant.replacement) &&
        !constantPlaces.get(mutant.start)?.has(mutant.end))
    ) {
      return null
    }
    let texts = writeCheckedTexts(source, mutant, places)
    let error = readError(checker.check(name, texts.tested))
    if (error !== null && texts.shown !== texts.tested) {
      error = readError(checker.check(name, texts.shown))
    }
    return error
  }
}

/**
 * Builds the warning about survivors the type check left unchecked.
 *
 * @param count - Survivors not checked.
 * @param problem - Why, as the end of the sentence.
 * @returns The warning.
 */
function describeSkip(count: number, problem: string): Diagnostic {
  return {
    message: `The types of ${pluralize(count, 'survivor')} were not checked, as ${problem}`,
    code: 'typecheck-skipped',
    severity: 'warning',
    column: null,
    file: null,
    line: null,
  }
}

/**
 * Reads the message of a thrown value, without the stack of the compiler that
 * TypeScript 7.1 and later put after it when they panic.
 *
 * @param error - Thrown value.
 * @returns The first line of its message.
 */
function readMessage(error: unknown): string {
  let message = error instanceof Error ? error.message : String(error)
  return message.split('\n', 1)[0]!
}

/**
 * Reads the error a checked text adds to a file without errors.
 *
 * @param checked - Errors of the text.
 * @returns The first error in code that is reached, or null when there is none
 *   or the text does not parse.
 */
function readError(checked: CheckedText): string | null {
  return checked.parsed ? (checked.reached[0] ?? null) : null
}

/**
 * Gives way to other tasks, such as the handling of a signal, before a step
 * that blocks this process and after the last one. Ctrl+C ends the compiler of
 * TypeScript 7.1 and later too, a process of its own, so its failure may be the
 * first this process sees of the signal.
 *
 * @param signal - Signal of the run.
 * @throws The reason of the signal, once it aborted.
 */
async function giveWay(signal: AbortSignal): Promise<void> {
  await nextTurn()
  signal.throwIfAborted()
}
