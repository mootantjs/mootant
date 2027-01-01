import { parseArgs } from 'node:util'

import type { ReportFormat } from './report/format-report'

import { getReportFormat } from '../core/run/get-report-format'

/**
 * Decimal integer from 1 up, without a sign or leading zeros.
 */
const POSITIVE_INTEGER_PATTERN = /^[1-9]\d*$/u

/**
 * Help text shown for `--help` and when no command is given.
 */
let helpText = `Usage:
  $ mootant <command> [options]

Commands:
  list <paths...>      List the mutants of files and directories
  run [paths...]       Run the tests against the mutants of files and
                       directories (default: run.paths of the configuration)

Options:
  --config <path>      Configuration file (default: searched from the current
                       directory up: mootant.config.{js,ts,...}, .mootantrc or
                       the "mootant" key of package.json)
  --preset <name>      Mutator preset: recommended, strict or a plugin preset;
                       replaces the presets of the configuration
                       (default: recommended)
  --since <ref>        Only mutants on lines changed since the merge base of
                       <ref> and HEAD, uncommitted changes and untracked files
                       included, and the mutants their skipped changes are
                       left to
  --format <name>      Report format: text (default), json (for scripts),
                       agent (compact lines for AI agents) or github (run:
                       text with annotations and a job summary in GitHub
                       Actions); for run, json and agent list only the
                       mutants to act on (survived, no coverage, error), each
                       with its likeliest test files and one covering test
  --json               Same as --format json
  --all                run: with --format json or agent, list every mutant
  --no-color           Print without colors (also NO_COLOR=1); --color forces
                       them
  --skipped            list: also list the mutants that were considered and
                       skipped, with the reason; code that is never mutated,
                       such as types, decorators and enums, is not listed
  --threshold <score>  run: lowest mutation score from 0 to 100 that passes;
                       below it the exit code is 1
  --concurrency <n>    run: most test files at once (default: maxWorkers of
                       Vitest or Jest, --parallel of Bun, or CPU cores
                       - 1)
  --fast               run: try many mutants in one test run; faster, but a
                       kill may be false (state left by earlier tries)
  --parallel-units     run: run a test file for several mutants at once;
                       faster, but a verdict may be false if the tests use a
                       fixed file, port or database
  --no-cache           run: run every mutant again instead of reusing the
                       verdicts of earlier runs
  --incremental        run: reuse a verdict while the code of its mutant and
                       its tests stay the same, even after changes elsewhere;
                       faster after an edit, but a verdict may be stale
  --no-typecheck       run: keep survivors whose mutant does not compile in a
                       TypeScript project, instead of marking them compile
                       errors outside the score
  --mutant <id>        run: run only this mutant, by its id or a unique prefix
                       of 4 characters or more, as reports print it; repeat
                       for more
  --report <file>      run: also write a report to the file, in the format of
                       its extension: .html (page to explore), .json (every
                       mutant with every field, as --json --all --verbose
                       prints) or .sarif (for GitHub code scanning); repeat
                       for more; replaces run.report of the configuration,
                       which --no-report skips
  --ui                 run: show the files in the browser and run from there
                       everything, a folder, a file or a mutant, with live
                       progress; keeps running until Ctrl+C
  --verbose            With --json, print the full report (offsets, original
                       and replacement texts, every covering test, timings);
                       run: show what the tests print and, in the text report,
                       the covering test of each survivor and the runs of the
                       test runner
  -h, --help           Display this message
  -v, --version        Display version number`

/**
 * ParseArgs configuration of the supported flags. `parseArgs` takes
 * `--no-<name>` of boolean options only, so `no-report` is declared for
 * `--no-report` to pass; its value, false, still goes to the list of `report`.
 */
let parserOptions = {
  mutant: { type: 'string', multiple: true },
  report: { type: 'string', multiple: true },
  version: { type: 'boolean', short: 'v' },
  'parallel-units': { type: 'boolean' },
  help: { type: 'boolean', short: 'h' },
  incremental: { type: 'boolean' },
  'no-report': { type: 'boolean' },
  concurrency: { type: 'string' },
  typecheck: { type: 'boolean' },
  threshold: { type: 'string' },
  verbose: { type: 'boolean' },
  skipped: { type: 'boolean' },
  color: { type: 'boolean' },
  config: { type: 'string' },
  preset: { type: 'string' },
  cache: { type: 'boolean' },
  format: { type: 'string' },
  since: { type: 'string' },
  fast: { type: 'boolean' },
  json: { type: 'boolean' },
  all: { type: 'boolean' },
  ui: { type: 'boolean' },
} as const

/**
 * Formats `--format` takes; `github` only for `run`.
 */
let reportFormats: RunOptions['format'][] = ['text', 'json', 'agent', 'github']

/**
 * Options that only the `run` command reads.
 */
let runOnlyOptions = [
  'threshold',
  'concurrency',
  'incremental',
  'cache',
  'typecheck',
  'fast',
  'parallel-units',
  'mutant',
  'report',
  'all',
  'ui',
] as const

/**
 * Options of the `run` command. Settings left out come from the configuration.
 */
export interface RunOptions {
  /**
   * Format of the report, from `--format`, or `json` with `--json`; text by
   * default. `github` prints the text report with GitHub annotations and adds a
   * job summary.
   */
  format: ReportFormat | 'github'

  /**
   * True when `--parallel-units` is given, false with `--no-parallel-units`.
   */
  parallelUnits?: boolean

  /**
   * True when `--incremental` is given, false with `--no-incremental`.
   */
  incremental?: boolean

  /**
   * Most test files at once, when `--concurrency` is given.
   */
  concurrency?: number

  /**
   * Ids of the only mutants to run, from `--mutant`; empty for every mutant.
   */
  mutantIds: string[]

  /**
   * False when `--no-typecheck` is given, true with `--typecheck`.
   */
  typecheck?: boolean

  /**
   * Lowest total score that passes, when `--threshold` is given.
   */
  threshold?: number

  /**
   * Paths of the report files, relative to the working directory, when
   * `--report` is given; empty with `--no-report`.
   */
  reports?: string[]

  /**
   * Whether to show what the tests print and, in the text report, covering
   * tests and runs, and to print the full JSON report; the agent report stays
   * the same.
   */
  verbose: boolean

  /**
   * Files and directories to mutate, as given on the command line; empty to use
   * `run.paths` of the configuration.
   */
  paths: string[]

  /**
   * Path of the configuration file, when `--config` is given.
   */
  config?: string

  /**
   * Preset id, when `--preset` is given.
   */
  preset?: string

  /**
   * False when `--no-cache` is given, true with `--cache`.
   */
  cache?: boolean

  /**
   * Git revision, when `--since` is given.
   */
  since?: string

  /**
   * True when `--fast` is given.
   */
  fast?: boolean

  /**
   * Whether the JSON or agent report lists every mutant, not only the ones to
   * act on.
   */
  all: boolean

  /**
   * True when `--ui` is given, false with `--no-ui`.
   */
  ui?: boolean
}

/**
 * Options of the `list` command.
 */
export interface ListOptions {
  /**
   * Format of the report, from `--format`, or `json` with `--json`; text by
   * default.
   */
  format: ReportFormat

  /**
   * Whether to list skipped candidates too.
   */
  skipped: boolean

  /**
   * Whether the JSON report is the full one rather than the slim one.
   */
  verbose: boolean

  /**
   * Files and directories to list, as given on the command line.
   */
  paths: string[]

  /**
   * Path of the configuration file, when `--config` is given.
   */
  config?: string

  /**
   * Preset id, when `--preset` is given.
   */
  preset?: string

  /**
   * Git revision, when `--since` is given.
   */
  since?: string
}

/**
 * Result of parsing CLI arguments. `kind` discriminates what the caller should
 * do next.
 */
export type ParseArgumentsResult =
  | { options: ListOptions; kind: 'list' }
  | { options: RunOptions; kind: 'run' }
  | { message: string; kind: 'error' }
  | { kind: 'version'; text: string }
  | { kind: 'help'; text: string }

/**
 * Option values `parseArgs` returns for the supported flags.
 */
type ParsedValues = ReturnType<
  typeof parseArgs<{ options: typeof parserOptions }>
>['values']

/**
 * Parse CLI arguments.
 *
 * `--help` wins over everything, `--version` over the command. Without a
 * command the help text is shown. Options may appear anywhere.
 *
 * @param argv - Raw arguments, typically `process.argv.slice(2)`.
 * @param appVersion - Version string used for `--version`.
 * @returns A discriminated result describing what the caller should do.
 */
export function parseArguments(
  argv: string[],
  appVersion: string,
): ParseArgumentsResult {
  try {
    let { positionals, values } = parseArgs({
      allowPositionals: true,
      options: parserOptions,
      allowNegative: true,
      strict: true,
      args: argv,
    })

    if (values.help) {
      return { text: helpText, kind: 'help' }
    }

    if (values.version) {
      return {
        text: `mootant/${appVersion} ${process.platform}-${process.arch} node-${process.version}`,
        kind: 'version',
      }
    }

    let [command, ...paths] = positionals

    if (command === undefined) {
      return { text: helpText, kind: 'help' }
    }

    if (
      values.since !== undefined &&
      (values.since === '' || values.since.startsWith('-'))
    ) {
      return {
        message: '--since expects a git revision, such as --since main.',
        kind: 'error',
      }
    }

    let requested = values.format ?? (values.json === true ? 'json' : 'text')
    let format = reportFormats.find(name => name === requested)
    if (format === undefined) {
      return {
        message: '--format expects text, json, agent or github.',
        kind: 'error',
      }
    }

    if (format !== 'json' && values.json === true) {
      return {
        message: '--json is the same as --format json; drop one of them.',
        kind: 'error',
      }
    }

    if (command === 'run') {
      return parseRunOptions(values, paths, format)
    }

    if (command === 'list') {
      return parseListOptions(values, paths, format)
    }

    return {
      message: `Unknown command '${command}'. Run 'mootant --help' for usage.`,
      kind: 'error',
    }
  } catch (error) {
    return { message: (error as Error).message, kind: 'error' }
  }
}

/**
 * Checks and converts the options of the `run` command.
 *
 * @param values - Parsed option values.
 * @param paths - Paths after the command.
 * @param format - Format of the report.
 * @returns Run options, or an error for an option out of range, one that only
 *   `list` reads or one the format does not take.
 */
function parseRunOptions(
  values: ParsedValues,
  paths: string[],
  format: RunOptions['format'],
): ParseArgumentsResult {
  if (values.skipped !== undefined) {
    return {
      message: '--skipped applies to the list command only.',
      kind: 'error',
    }
  }
  let threshold =
    values.threshold === undefined ? undefined : Number(values.threshold)
  if (
    threshold !== undefined &&
    (values.threshold!.trim() === '' ||
      !(threshold >= 0) ||
      !(threshold <= 100))
  ) {
    return {
      message: '--threshold expects a number from 0 to 100.',
      kind: 'error',
    }
  }
  if (
    values.concurrency !== undefined &&
    !POSITIVE_INTEGER_PATTERN.test(values.concurrency)
  ) {
    return {
      message: '--concurrency expects a positive integer.',
      kind: 'error',
    }
  }
  let reports = getReports(values.report)
  if (
    reports?.some(
      file => file.startsWith('-') || getReportFormat(file) === null,
    )
  ) {
    return {
      message:
        '--report expects a path that ends in .html, .json or .sarif, such as --report mootant.json.',
      kind: 'error',
    }
  }
  if (format !== 'text' && values.ui === true) {
    return {
      message: `--ui shows the report in the browser; drop ${values.json === true ? '--json' : `--format ${format}`}.`,
      kind: 'error',
    }
  }
  if (values.all === true && values.ui === true) {
    return {
      message: '--ui shows the report in the browser; drop --all.',
      kind: 'error',
    }
  }
  if (reports !== undefined && reports.length > 0 && values.ui === true) {
    return {
      message: '--ui shows the report in the browser; drop --report.',
      kind: 'error',
    }
  }
  if ((format === 'text' || format === 'github') && values.all === true) {
    return {
      message:
        '--all applies to the agent and JSON reports only; use --format agent or --format json.',
      kind: 'error',
    }
  }
  if (values.incremental === true && values.cache === false) {
    return {
      message: '--incremental reuses cached verdicts; drop --no-cache.',
      kind: 'error',
    }
  }
  return {
    options: {
      ...(values.concurrency !== undefined && {
        concurrency: Number(values.concurrency),
      }),
      ...(threshold !== undefined && { threshold }),
      ...(values.incremental !== undefined && {
        incremental: values.incremental,
      }),
      ...(values['parallel-units'] !== undefined && {
        parallelUnits: values['parallel-units'],
      }),
      ...(values.fast !== undefined && { fast: values.fast }),
      ...(reports !== undefined && { reports }),
      ...(values.ui !== undefined && { ui: values.ui }),
      ...(values.cache !== undefined && { cache: values.cache }),
      ...(values.typecheck !== undefined && { typecheck: values.typecheck }),
      ...(values.config !== undefined && { config: values.config }),
      ...(values.preset !== undefined && { preset: values.preset }),
      ...(values.since !== undefined && { since: values.since }),
      verbose: values.verbose ?? false,
      mutantIds: values.mutant ?? [],
      all: values.all ?? false,
      format,
      paths,
    },
    kind: 'run',
  }
}

/**
 * Checks and converts the options of the `list` command.
 *
 * @param values - Parsed option values.
 * @param paths - Paths after the command.
 * @param format - Format of the report.
 * @returns List options, or an error for an option or a format that only `run`
 *   reads, for `--verbose` with a format other than JSON, or for a missing
 *   path.
 */
function parseListOptions(
  values: ParsedValues,
  paths: string[],
  format: RunOptions['format'],
): ParseArgumentsResult {
  let runOnly = runOnlyOptions.find(name => values[name] !== undefined)
  if (runOnly !== undefined) {
    return {
      message: `--${runOnly} applies to the run command only.`,
      kind: 'error',
    }
  }

  if (format === 'github') {
    return {
      message: '--format github applies to the run command only.',
      kind: 'error',
    }
  }

  if (format !== 'json' && values.verbose === true) {
    return {
      message:
        '--verbose applies to the JSON report of list only; use --format json.',
      kind: 'error',
    }
  }

  if (paths.length === 0) {
    return {
      message:
        "The list command expects at least one path, for example 'mootant list src'.",
      kind: 'error',
    }
  }

  return {
    options: {
      ...(values.config !== undefined && { config: values.config }),
      ...(values.preset !== undefined && { preset: values.preset }),
      ...(values.since !== undefined && { since: values.since }),
      verbose: values.verbose ?? false,
      skipped: values.skipped ?? false,
      format,
      paths,
    },
    kind: 'list',
  }
}

/**
 * Reads the paths of `--report`, of which `--no-report` drops those before it,
 * so the last of the two wins as with other options.
 *
 * @param values - Paths in the order given, with false for each `--no-report`,
 *   or undefined without either.
 * @returns The paths, empty when `--no-report` comes last, or undefined without
 *   either.
 */
function getReports(
  values: readonly (string | false)[] | undefined,
): undefined | string[] {
  return values
    ?.slice(values.lastIndexOf(false) + 1)
    .filter(value => value !== false)
}
