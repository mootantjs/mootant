import { appendFile } from 'node:fs/promises'
import path from 'node:path'

import type { RunReport } from '../types/report/run-report'
import type { RunOutcome } from '../types/cli/run-outcome'
import type { RunResult } from '../types/run/run-result'
import type { TextStyle } from '../types/cli/text-style'
import type { LiveRun } from '../types/cli/live-run'
import type { RunOptions } from './parse-arguments'

import { formatGithubAnnotations } from './report/format-github-annotations'
import { formatWorkflowCommand } from './report/format-workflow-command'
import { formatGithubSummary } from './report/format-github-summary'
import { formatSarifReport } from './report/format-sarif-report'
import { getShortIdLength } from './report/get-short-id-length'
import { formatRecheckCommand } from './format-recheck-command'
import { createGitLocator } from './report/create-git-locator'
import { printDiagnostics } from './report/print-diagnostics'
import { formatRunReport } from './report/format-run-report'
import { getBuiltInAdapters } from './get-built-in-adapters'
import { redirectStdout } from './terminal/redirect-stdout'
import { buildPageReport } from './html/build-page-report'
import { buildRunReport } from './report/build-run-report'
import { getRepositoryPath } from './get-repository-path'
import { createRunProgress } from './create-run-progress'
import { getFileScores } from './report/get-file-scores'
import { getTextStyle } from './terminal/get-text-style'
import { formatCommand } from './report/format-command'
import { writeReportFile } from './write-report-file'
import { watchInterrupts } from './watch-interrupts'
import { getSymbols } from './terminal/get-symbols'
import { pluralize } from '../core/text/pluralize'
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
 * text report. `--format github` prints the text report, then the workflow
 * commands of GitHub annotations (`formatGithubAnnotations`), and adds the job
 * summary to the file of `GITHUB_STEP_SUMMARY`, with only a warning when it
 * cannot; a run that fails before its report prints the error as an annotation
 * as well. When the run asks for an HTML report or `--sarif` for a SARIF one,
 * it is written after the report is printed and its path goes to stderr; a
 * report that cannot be written is an error. The paths of the SARIF report and
 * of the job summary are resolved, and the paths of reports printed, from the
 * working directory where the run started, so code of the project that changes
 * it during the run does not move them. SIGHUP, SIGINT or SIGTERM during the
 * run (`watchInterrupts`) ends the progress at once, without the line of the
 * running phase, and interrupts the run, which stops its test processes,
 * removes its files and saves the verdicts it has to the cache; then nothing is
 * printed and the process ends by that signal, after 5 seconds even when the
 * cleanup did not end. With any format but text, what the project's code writes
 * to stdout during the run, such as a configuration's `console.log`, goes to
 * stderr (`redirectStdout`), so stdout holds only the report, with `--format
 * github` the workflow commands too. With `--ui`, nothing runs at first: the
 * browser shows the files of the paths, listed as `mootant list` lists them,
 * and the command runs what the page asks for, each run printed as above, until
 * Ctrl+C (`startUi`); a list or a page that fails is an error.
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
  let { verbose, format, sarif, all, ui, ...settings } = options
  let github = format === 'github'
  let text = format === 'text' || github
  let directory = process.cwd()
  let sarifFile = sarif === undefined ? null : path.resolve(directory, sarif)
  let summary = process.env['GITHUB_STEP_SUMMARY'] ?? ''
  let summaryFile =
    github && summary !== '' ? path.resolve(directory, summary) : null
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
    let restore = format === 'text' ? () => {} : redirectStdout()
    let result: RunResult
    try {
      result = await runMutants({
        onProgress: event => {
          progress.handle(event)
          live?.onProgress(event)
        },
        ...(sarifFile !== null && { outputs: [sarifFile] }),
        builtIns: getBuiltInAdapters(),
        signal,
        ...(live && { skipped: true }),
        ...settings,
        cwd: directory,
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
    let command = formatCommand('run', options)
    let output = formatRunReport(
      report,
      format === 'github' ? 'text' : format,
      {
        ...(text && process.stdout.isTTY && { files: getFileScores(result) }),
        idLength: getShortIdLength(result.listedIds),
        style: getTextStyle(process.stdout),
        command,
        verbose,
        recheck,
      },
    )
    let repository =
      github || sarifFile !== null ?
        {
          base: await getRepositoryPath(result.root),
          locate: createGitLocator(result.files),
        }
      : null
    let annotations =
      repository && github ?
        formatGithubAnnotations(report, repository.base, repository.locate)
      : []
    console.info(
      annotations.length === 0 ?
        output
      : `${output}\n\n${annotations.join('\n')}`,
    )
    if (!report.summary.passed) {
      process.exitCode = 1
    }
    if (summaryFile !== null) {
      await appendJobSummary(report, summaryFile, {
        style: errorStyle,
        command,
      })
    }
    if (repository && sarifFile !== null) {
      await saveSarifReport(report, sarifFile, {
        ...repository,
        style: errorStyle,
        directory,
      })
    }
    if (result.html !== null) {
      await saveHtmlReport(result, result.html, {
        command: `${command}${options.html ? ' --html' : ''}`,
        style: errorStyle,
        directory,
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
    let message = String((error as undefined | Error)?.message ?? error)
    console.error(`${colors.red('Error:')} ${message}`)
    if (github) {
      console.info(
        formatWorkflowCommand('error', [['title', 'Mootant']], message),
      )
    }
    process.exitCode = 1
    return { kind: 'failed', message }
  }
}

/**
 * Writes the SARIF report of a run (`formatSarifReport`, `saveReport`) and,
 * once it is written, tells on stderr how many results it left out past the
 * most GitHub shows.
 *
 * @param report - Report of the run.
 * @param file - Absolute path of the report.
 * @param options - Project root as `getRepositoryPath` gives it, the mover of
 *   positions to the lines of git, the working directory where the run started
 *   and the style of stderr.
 * @param options.base - Project root as `getRepositoryPath` gives it.
 * @param options.locate - Mover of report positions to the lines of git.
 * @param options.directory - Working directory where the run started.
 * @param options.style - Colors and symbols of stderr.
 */
async function saveSarifReport(
  report: RunReport,
  file: string,
  options: {
    locate: ReturnType<typeof createGitLocator>
    directory: string
    style: TextStyle
    base: string
  },
): Promise<void> {
  let { omitted, text } = formatSarifReport(
    report,
    options.base,
    options.locate,
  )
  let saved = await saveReport(
    file,
    { label: 'sarif report', name: 'SARIF report', build: () => text },
    options,
  )
  if (saved && omitted > 0) {
    console.error(
      options.style.colors.gray(
        `The SARIF report leaves out ${pluralize(omitted, 'more result')}, past the most GitHub shows.`,
      ),
    )
  }
}

/**
 * Writes a report file (`writeReportFile`) and prints its path, relative to the
 * working directory where the run started, to stderr; a report that cannot be
 * written is printed as an error and fails the command.
 *
 * @param file - Absolute path of the report.
 * @param report - How to build the text of the report and how to name it.
 * @param report.build - Builds the text of the report.
 * @param report.label - Label of the line with its path, such as `html report`.
 * @param report.name - Name in the error, such as `HTML report`.
 * @param options - Working directory where the run started and the style of
 *   stderr.
 * @param options.directory - Working directory where the run started.
 * @param options.style - Colors of stderr.
 * @returns Whether the report was written.
 */
async function saveReport(
  file: string,
  report: {
    build(): Promise<string> | string
    label: string
    name: string
  },
  options: { directory: string; style: TextStyle },
): Promise<boolean> {
  let { colors } = options.style
  try {
    await writeReportFile(file, await report.build())
    console.error(
      `${colors.gray(`${report.label}:`)} ${path.relative(options.directory, file)}`,
    )
    return true
  } catch (error) {
    console.error(
      `${colors.red('Error:')} The ${report.name} could not be written to ${file}: ${(error as Error).message}`,
    )
    process.exitCode = 1
    return false
  }
}

/**
 * Writes the HTML report of a run (`saveReport`). The page template, with the
 * fonts, styles and client it embeds, loads only here, so a run without an HTML
 * report never reads it.
 *
 * @param result - Outcome of the run.
 * @param file - Absolute path of the report.
 * @param options - Command lines of the run and of a re-check, the working
 *   directory where the run started and the style of stderr.
 * @param options.command - Command line of the run.
 * @param options.recheck - Command line before `--mutant`.
 * @param options.directory - Working directory where the run started.
 * @param options.style - Colors of stderr.
 */
async function saveHtmlReport(
  result: RunResult,
  file: string,
  options: {
    directory: string
    style: TextStyle
    recheck: string
    command: string
  },
): Promise<void> {
  await saveReport(
    file,
    {
      build: async () => {
        let report = buildPageReport(result, {
          recheck: options.recheck,
          command: options.command,
        })
        let { formatHtmlReport } = await import('./html/format-html-report')
        return formatHtmlReport(report)
      },
      label: 'html report',
      name: 'HTML report',
    },
    options,
  )
}

/**
 * Adds the job summary of a run (`formatGithubSummary`) to the file of
 * `GITHUB_STEP_SUMMARY`, which GitHub Actions sets for each step. A summary
 * that cannot be written is printed as a warning and leaves the exit code
 * alone, which stays that of the text report.
 *
 * @param report - Report of the run.
 * @param file - Absolute path of the job summary.
 * @param options - Command of the run and the style of stderr.
 * @param options.command - Command of the run.
 * @param options.style - Colors and symbols of stderr.
 */
async function appendJobSummary(
  report: RunReport,
  file: string,
  options: { style: TextStyle; command: string },
): Promise<void> {
  try {
    await appendFile(file, formatGithubSummary(report, options.command))
  } catch (error) {
    let { warning } = getSymbols(options.style.unicode)
    console.warn(
      `${options.style.colors.yellow(warning)} The job summary could not be written to ${file}: ${(error as Error).message}`,
    )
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
  let { verbose, format, sarif, all, ui, ...settings } = options
  return runMutants({
    builtIns: getBuiltInAdapters(),
    ...settings,
    cwd: process.cwd(),
    mutantIds: [],
    skipped: true,
    list: true,
  })
}
