import type { RunOptions } from '../../cli/parse-arguments'

/**
 * Options of the command line a run of the page of `mootant run --ui` replaces:
 * none for the scope of the command line, the paths of a folder or a file, or
 * the mutant to check again with `--since` left out.
 */
export type RunScope = Partial<
  Pick<RunOptions, 'mutantIds' | 'paths' | 'since'>
>
