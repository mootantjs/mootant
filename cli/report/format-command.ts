/**
 * Arguments a shell takes as they are, without quotes.
 */
const PLAIN_ARGUMENT_PATTERN = /^[\w%+,\-./:=@]+$/u

/**
 * Options of a command that change what it does, as a report shows them.
 */
interface CommandOptions {
  /**
   * Whether units of one test file run at once, from `--parallel-units` or
   * `--no-parallel-units`.
   */
  parallelUnits?: boolean

  /**
   * Whether verdicts are reused by region, from `--incremental` or
   * `--no-incremental`.
   */
  incremental?: boolean

  /**
   * Ids of the only mutants to run, from `--mutant`.
   */
  mutantIds?: string[]

  /**
   * Most test files at once, from `--concurrency`.
   */
  concurrency?: number

  /**
   * Whether survivors are type-checked, from `--typecheck` or `--no-typecheck`.
   */
  typecheck?: boolean

  /**
   * Lowest score that passes, from `--threshold`.
   */
  threshold?: number

  /**
   * Paths of the report files, from `--report`; only the page of an HTML report
   * shows them.
   */
  reports?: string[]

  /**
   * Whether skipped candidates are listed, from `--skipped`.
   */
  skipped?: boolean

  /**
   * Files and directories, as given.
   */
  paths: string[]

  /**
   * Configuration file, from `--config`.
   */
  config?: string

  /**
   * Preset id, from `--preset`.
   */
  preset?: string

  /**
   * Whether verdicts of earlier runs are reused, from `--cache` or
   * `--no-cache`.
   */
  cache?: boolean

  /**
   * Git revision, from `--since`.
   */
  since?: string

  /**
   * Whether batch tries are on, from `--fast` or `--no-fast`.
   */
  fast?: boolean
}

/**
 * Builds a mootant command line from its options, such as `mootant run src
 * --fast --mutant 3f2a`: the paths, then the options that change what the
 * command does, in a fixed order, and the report files it writes; options that
 * only change what it prints, such as `--json` or `--verbose`, are left out.
 * Arguments a shell would split are quoted, so the line can be copied and run.
 *
 * @param command - Name of the command.
 * @param options - Paths and options as given.
 * @returns The command line.
 */
export function formatCommand(
  command: 'list' | 'run',
  options: CommandOptions,
): string {
  let parts = ['mootant', command, ...options.paths.map(quote)]
  if (options.config !== undefined) {
    parts.push('--config', quote(options.config))
  }
  if (options.preset !== undefined) {
    parts.push('--preset', quote(options.preset))
  }
  if (options.since !== undefined) {
    parts.push('--since', quote(options.since))
  }
  if (options.skipped === true) {
    parts.push('--skipped')
  }
  if (options.fast !== undefined) {
    parts.push(options.fast ? '--fast' : '--no-fast')
  }
  if (options.parallelUnits !== undefined) {
    parts.push(
      options.parallelUnits ? '--parallel-units' : '--no-parallel-units',
    )
  }
  if (options.cache !== undefined) {
    parts.push(options.cache ? '--cache' : '--no-cache')
  }
  if (options.incremental !== undefined) {
    parts.push(options.incremental ? '--incremental' : '--no-incremental')
  }
  if (options.typecheck !== undefined) {
    parts.push(options.typecheck ? '--typecheck' : '--no-typecheck')
  }
  if (options.threshold !== undefined) {
    parts.push('--threshold', String(options.threshold))
  }
  if (options.concurrency !== undefined) {
    parts.push('--concurrency', String(options.concurrency))
  }
  if (options.mutantIds !== undefined) {
    for (let id of options.mutantIds) {
      parts.push('--mutant', quote(id))
    }
  }
  if (options.reports !== undefined) {
    for (let file of options.reports) {
      parts.push('--report', quote(file))
    }
  }
  return parts.join(' ')
}

/**
 * Quotes an argument for a shell when it holds characters the shell would read,
 * such as spaces.
 *
 * @param argument - Argument as given.
 * @returns The argument, in single quotes when needed.
 */
function quote(argument: string): string {
  return PLAIN_ARGUMENT_PATTERN.test(argument) ? argument : (
      `'${argument.replaceAll("'", String.raw`'\''`)}'`
    )
}
