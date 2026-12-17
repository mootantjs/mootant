import path from 'node:path'

import type { RunOutcome } from '../types/cli/run-outcome'
import type { RunResult } from '../types/run/run-result'
import type { TextStyle } from '../types/cli/text-style'
import type { LiveRun } from '../types/cli/live-run'
import type { RunOptions } from './parse-arguments'

import { getShortIdLength } from './report/get-short-id-length'
import { formatRecheckCommand } from './format-recheck-command'
import { printDiagnostics } from './report/print-diagnostics'
import { formatRunReport } from './report/format-run-report'
import { getBuiltInAdapters } from './get-built-in-adapters'
import { redirectStdout } from './terminal/redirect-stdout'
import { buildPageReport } from './html/build-page-report'
import { writeHtmlReport } from './html/write-html-report'
import { buildRunReport } from './report/build-run-report'
import { createRunProgress } from './create-run-progress'
import { getFileScores } from './report/get-file-scores'
import { getTextStyle } from './terminal/get-text-style'
import { formatCommand } from './report/format-command'
import { watchInterrupts } from './watch-interrupts'
import { runMutants } from '../core/run-mutants'

/**
 * Runs the run command and prints its report. Live progress goes to stderr and
 * is erased before the report, so stdout holds only the report, pure JSON with
 * `--json`. What the tests write is shown with `--verbose`, else only when the
 * run fails. Never rejects: the exit code is 1 when the run does not pass (an
 * error diagnostic, a mutant without a verdict, a score below the threshold) or
 * fails, so piped output is never cut. Re-check commands leave `--since` out:
 * `--mutant` already pins the mutant, which the changed lines may no longer
 * hold after a commit or a rebase. `--json` prints the slim report, `--json
 * --verbose` the full one; `--format agent` prints the report for AI agents,
 * which holds the diagnostics, so they are not printed to stderr as for the
 * text report. A terminal also gets the files with the lowest scores in the
 * text report. When the run asks for an HTML report, it is written after the
 * report is printed and its path goes to stderr; a report that cannot be
 * written is an error. SIGHUP, SIGINT or SIGTERM during the run
 * (`watchInterrupts`) ends the progress at once, without the line of the
 * running phase, and interrupts the run, which stops its test processes and
 * removes its files; then nothing is printed and the process ends by that
 * signal, after 5 seconds even when the cleanup did not end. With `--json` or
 * `--format agent`, what the project's code writes to stdout during the run,
 * such as a configuration's `console.log`, goes to stderr (`redirectStdout`).
 * With `--ui`, nothing runs at first: the browser shows the files of the paths,
 * listed as `mootant list` lists them, and the command runs what the page asks
 * for, each run printed as above, until Ctrl+C (`startUi`); a list or a page
 * that fails is an error.
 *
 * @param options - Options of the run command.
 */
export async function runMutation(options: RunOptions): Promise<void> {
  if (options.ui !== true) {
    await runOnce(options, null)
    return
  }
  let { startUi } = await import('./ui/start-ui')
  try {
    await startUi(
      options,
      () => listForPage(options),
      (scope, live) => runOnce({ ...options, ...scope }, live),
    )
  } catch (error) {
    let { colors } = getTextStyle(process.stderr)
    console.error(`${colors.red('Error:')} ${(error as Error).message}`)
    process.exitCode = 1
  }
}

/**
 * Runs the mutants once, as `runMutation` describes. A run of `mootant run
 * --ui` also passes its events on and lists the skipped candidates as a run
 * with an HTML report does, for the page; its controller stops it, and the
 * watch of the signals aborts it as well. A run that the page stopped prints
 * only that it stopped and keeps the exit code, even when it ended with a
 * result anyway, so the page keeps what it showed; an error other than the stop
 * stays a failure.
 *
 * @param options - Options of the run command.
 * @param live - Controller and listener of a run of `--ui`, or null.
 * @returns How the run ended.
 */
async function runOnce(
  options: RunOptions,
  live: LiveRun | null,
): Promise<RunOutcome> {
  let { verbose, format, all, ui, ...settings } = options
  let text = format === 'text'
  let errorStyle = getTextStyle(process.stderr)
  let interrupts = watchInterrupts()
  let progress = createRunProgress(errorStyle, verbose)
  let signal = live?.controller.signal ?? interrupts.signal
  if (live) {
    interrupts.signal.addEventListener('abort', () => {
      live.controller.abort()
    })
  }
  signal.addEventListener('abort', () => {
    progress.stop()
  })
  try {
    let restore = text ? () => {} : redirectStdout()
    let result: RunResult
    try {
      result = await runMutants({
        onProgress: event => {
          progress.handle(event)
          live?.onProgress(event)
        },
        builtIns: getBuiltInAdapters(),
        signal,
        ...(live && { skipped: true }),
        ...settings,
        cwd: process.cwd(),
      })
    } finally {
      restore()
    }
    if (interrupts.end()) {
      return { kind: 'stopped' }
    }
    progress.finish()
    if (live?.controller.signal.aborted) {
      console.error(errorStyle.colors.gray('The run was stopped.'))
      return { kind: 'stopped' }
    }
    let recheck = formatRecheckCommand(options)
    let report = buildRunReport(result, { recheck, all })
    if (text) {
      printDiagnostics(report.diagnostics, errorStyle)
    }
    console.info(
      formatRunReport(report, format, {
        ...(text && process.stdout.isTTY && { files: getFileScores(result) }),
        idLength: getShortIdLength(result.listedIds),
        command: formatCommand('run', options),
        style: getTextStyle(process.stdout),
        verbose,
        recheck,
      }),
    )
    if (!report.summary.passed) {
      process.exitCode = 1
    }
    if (result.html !== null) {
      await saveHtmlReport(result, result.html, {
        command: `${formatCommand('run', options)}${options.html ? ' --html' : ''}`,
        style: errorStyle,
        recheck,
      })
    }
    return { kind: 'done', result }
  } catch (error) {
    if (interrupts.end()) {
      return { kind: 'stopped' }
    }
    progress.finish()
    let { colors } = errorStyle
    if (live && error === live.controller.signal.reason) {
      console.error(colors.gray('The run was stopped.'))
      return { kind: 'stopped' }
    }
    let output = progress.output()
    if (output.trim() !== '') {
      console.error(
        `${colors.gray('Output of the tests:')}\n${output.replace(/\n$/u, '')}\n`,
      )
    }
    let { message } = error as Error
    console.error(`${colors.red('Error:')} ${message}`)
    process.exitCode = 1
    return { kind: 'failed', message }
  }
}

/**
 * Writes the HTML report of a run and prints its path, relative to the working
 * directory, to stderr; a report that cannot be written is printed as an error
 * and fails the command. The page template, with the fonts, styles and client
 * it embeds, loads only here, so a run without an HTML report never reads it.
 *
 * @param result - Outcome of the run.
 * @param file - Absolute path of the report.
 * @param options - Command lines of the run and of a re-check, and the style of
 *   stderr.
 * @param options.command - Command line of the run.
 * @param options.recheck - Command line before `--mutant`.
 * @param options.style - Colors of stderr.
 */
async function saveHtmlReport(
  result: RunResult,
  file: string,
  options: { style: TextStyle; recheck: string; command: string },
): Promise<void> {
  let { colors } = options.style
  try {
    let report = buildPageReport(result, {
      recheck: options.recheck,
      command: options.command,
    })
    let { formatHtmlReport } = await import('./html/format-html-report')
    await writeHtmlReport(file, formatHtmlReport(report))
    console.error(
      `${colors.gray('html report:')} ${path.relative(process.cwd(), file)}`,
    )
  } catch (error) {
    console.error(
      `${colors.red('Error:')} The HTML report could not be written to ${file}: ${(error as Error).message}`,
    )
    process.exitCode = 1
  }
}

/**
 * Lists the mutants of the command line for the page of `mootant run --ui`,
 * with the skipped candidates, before anything runs: the test runner does not
 * start, and `--mutant` is left to the runs, so the page shows every file of
 * the paths.
 *
 * @param options - Options of the run command.
 * @returns Files of the paths with their mutants, and no verdicts.
 */
function listForPage(options: RunOptions): Promise<RunResult> {
  let { verbose, format, all, ui, ...settings } = options
  return runMutants({
    builtIns: getBuiltInAdapters(),
    ...settings,
    cwd: process.cwd(),
    mutantIds: [],
    skipped: true,
    list: true,
  })
}
