import { realpathSync } from 'node:fs'
import path from 'node:path'

import type { CacheInputs } from '../../types/adapter/cache-inputs'
import type { BunRuntime } from './types/bun-runtime'
import type { BunFlags } from './types/bun-flags'

import { VERDICT_VARIABLE_PATTERN } from '../shared/verdict-variable-pattern'
import { readTsconfigExtends } from '../shared/read-tsconfig-extends'
import { listTsconfigFiles } from '../shared/list-tsconfig-files'
import { compareCodeUnits } from '../../core/compare-code-units'
import { hashEnvironment } from '../shared/hash-environment'
import { addLinkedFiles } from '../shared/add-linked-files'
import { listFlagValues } from '../shared/list-flag-values'
import { replaceRoot } from '../shared/replace-root'
import { SLOT_VARIABLES } from './slot-variables'

/**
 * Variables that Bun itself reads, whether the tests do or not: its own, the
 * default port of `Bun.serve`, and those that decide whether it colors what it
 * prints and formats. Not those by which it tells its own processes something,
 * such as the script that started mootant, nor `BUN_OPTIONS`, whose words are
 * among the flags.
 */
const BUN_VARIABLES =
  /^(?:(?:NODE_)?PORT|BUN_(?!INTERNAL_|OPTIONS$).*|FORCE_COLOR|NO_COLOR)$/u

/**
 * Lists what every verdict of a session of Bun depends on beyond the inputs of
 * each test file. Files: the binary that the project's scripts run, by which a
 * later run knows an upgrade without a start of Bun, and the one behind it when
 * that is a shim or a script; the config, which may be missing; the
 * `tsconfig.json` files of the root (`listTsconfigFiles`), or a `jsconfig.json`
 * in their place, since the root's one decides the JSX options of every module;
 * and those that `--tsconfig-override` and `--env-file` name, the latter with
 * commas between several. Settings, with the root in their strings replaced, so
 * that a moved project keeps them (`replaceRoot`): the flags that every test
 * process gets, the preloads, whether the processes have numbers, the variables
 * that the test command and the option `env` set, the commit that Bun was built
 * from, and the hashes of the variables that change verdicts whether the tests
 * read them or not. The numbers that Bun gives its processes under `--parallel`
 * are left out of the variables that the tests see, as they change from unit to
 * unit.
 *
 * @param input - What the session runs with.
 * @param input.project - Variables as the tests see them.
 * @param input.set - Variables that the test command and the option set.
 * @param input.runtime - The project's Bun and its config.
 * @param input.flags - Words of the test command.
 * @param input.root - Project root.
 * @param input.bun - Path of the binary, or of a shim.
 * @returns Files, settings and environment hashes for the cache key.
 */
export function getBunCacheInputs(input: {
  set: Record<string, string>
  project: NodeJS.ProcessEnv
  runtime: BunRuntime
  flags: BunFlags
  root: string
  bun: string
}): CacheInputs {
  let { runtime, project, flags, root, bun, set } = input
  let words = [...flags.before, ...flags.after]
  let overrides = listFlagValues(words, new Set(['--tsconfig-override'])).map(
    name => path.resolve(root, name),
  )
  addLinkedFiles(overrides, readTsconfigExtends)
  let files = new Set([
    ...listTsconfigFiles(root, new Map(), { jsconfig: true }),
    ...(realpathSync(bun) === runtime.binary ? [] : [runtime.binary]),
    runtime.config,
    ...listFlagValues(words, new Set(['--env-file']))
      .flatMap(names => names.trim().split(','))
      .filter(Boolean)
      .map(name => path.resolve(root, name)),
    ...overrides,
    bun,
  ])
  let hashes = hashEnvironment(
    Object.fromEntries(
      Object.entries(project).filter(
        ([name]) => !flags.parallel || !SLOT_VARIABLES.includes(name),
      ),
    ),
  )
  return {
    settings: replaceRoot(
      {
        variables: Object.entries(hashes).filter(
          ([name]) =>
            VERDICT_VARIABLE_PATTERN.test(name) || BUN_VARIABLES.test(name),
        ),
        flags: [flags.before, flags.after],
        preloads: runtime.preloads,
        revision: runtime.revision,
        parallel: flags.parallel,
        env: set,
      },
      root,
    ),
    files: [...files].toSorted(compareCodeUnits),
    environment: { '': hashes },
  }
}
