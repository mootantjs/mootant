import type { RunOptions } from './parse-arguments'

import { formatCommand } from './report/format-command'

/**
 * Formats the command line that runs single mutants of a run again, before
 * `--mutant`: the paths, the configuration, the mode of the run and whether it
 * reuses verdicts and checks types, without `--since`, which the mutant ids
 * already narrow.
 *
 * @param options - Options of the run.
 * @returns Command line, such as `mootant run src --fast`.
 */
export function formatRecheckCommand(options: RunOptions): string {
  return formatCommand('run', {
    parallelUnits: options.parallelUnits,
    incremental: options.incremental,
    typecheck: options.typecheck,
    config: options.config,
    preset: options.preset,
    cache: options.cache,
    paths: options.paths,
    fast: options.fast,
  })
}
