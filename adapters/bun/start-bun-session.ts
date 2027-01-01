import { realpathSync, mkdirSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import path from 'node:path'

import type { AdapterSession } from '../../types/adapter/adapter-session'
import type { AdapterContext } from '../../types/adapter/adapter-context'
import type { BunAdapterOptions } from './types/bun-adapter-options'
import type { BunHandle, BunState } from './types/bun-handle'

import { readPreforkSwitch } from '../shared/read-prefork-switch'
import { getDisplayPath } from '../../core/run/get-display-path'
import { createBunEnvironment } from './create-bun-environment'
import { stopProcessGroup } from '../shared/stop-process-group'
import { describeChildFiles } from './describe-child-files'
import { getBunCacheInputs } from './get-bun-cache-inputs'
import { getSpareLimit } from '../shared/get-spare-limit'
import { listBunTestFiles } from './list-bun-test-files'
import { describeOddUnits } from './describe-odd-units'
import { splitBunOptions } from './split-bun-options'
import { findBunCommand } from './find-bun-command'
import { sortBunFlags } from './sort-bun-flags'
import { runIsolated } from './run-isolated'
import { VALUE_FLAGS } from './value-flags'
import { prepareBun } from './prepare-bun'
import { findBun } from './find-bun'
import { runDry } from './run-dry'

/**
 * Starts a session of `bun test`: finds the test command (`findBunCommand`) and
 * the project's Bun (`findBun`), asks that Bun for its version and the
 * project's config and writes the configs of the session (`prepareBun`), and
 * lets it list the test files (`listBunTestFiles`) that the paths and filters
 * of the command choose. The words of `BUN_OPTIONS` count as flags before those
 * of the command and the module of `BUN_INSPECT_PRELOAD` as its last preload,
 * as in Bun, and `sortBunFlags` tells which flags every test process gets. Each
 * test process is the real binary, past the shim of a version manager, with
 * `test`, those flags, the session's config, whose first preload is mootant's,
 * a JUnit report of its own, then one test file, in the project root, with the
 * variables of `createBunEnvironment`. It gets its unit through file descriptor
 * 3, except on Windows, where it gets it in a variable. Isolated runs start
 * spare test processes (`createSpareProcesses`), up to the cores the running
 * units leave free (`getSpareLimit`), unless `MOOTANT_PREFORK=0`
 * (`readPreforkSwitch`) or Windows rule them out. As many test files run at
 * once as the context says, else as `--parallel` of the command does, else as
 * there are cores but one. Closing the session stops the processes that still
 * run, spares too, and so does an interrupt of the run
 * (`AdapterContext.signal`), after which none starts. The warnings of the
 * session start with those of the test command.
 *
 * @param context - Switched files, work directory, concurrency and root.
 * @param options - Options of the adapter.
 * @returns Session whose methods run the tests.
 * @throws {Error} When mootant itself runs on Bun, when the command does not
 *   run `bun test` alone in the root, or the words of `BUN_OPTIONS` before it
 *   make it another one, when Bun is missing, too old, does not answer or
 *   cannot read its config, when the real path of the root has a colon, and
 *   when Bun lists no test files or does not end in time.
 * @throws The reason of the context's signal once it aborted.
 */
export async function startBunSession(
  context: AdapterContext,
  options: BunAdapterOptions,
): Promise<AdapterSession> {
  if (process.versions['bun'] !== undefined) {
    throw new Error(
      'The bun adapter runs on Node.js, but Bun runs mootant; install Node.js if the PATH has none, and start mootant with it, so without --bun and without bun = true under [run] in bunfig.toml.',
    )
  }
  let { root } = context
  let prefork = readPreforkSwitch()
  let command = await findBunCommand(root, options.command)
  let { restore, project, env } = createBunEnvironment(
    process.env,
    command.env,
    options.env ?? {},
  )
  let words = [
    ...splitBunOptions(project['BUN_OPTIONS'] ?? ''),
    ...command.before,
    'test',
  ]
  let place = words.findIndex(word => !word.startsWith('-'))
  if (words[place] !== 'test' || VALUE_FLAGS.has(words[place - 1]!)) {
    throw new Error(
      'BUN_OPTIONS makes Bun run something else than bun test; write each flag there as one word with its value, such as --timeout=5000.',
    )
  }
  let flags = sortBunFlags({
    before: words.slice(0, -1),
    after: command.after,
  })
  let last = project['BUN_INSPECT_PRELOAD']
  if (last !== undefined) {
    flags.preloads.push(last)
  }
  let folder = path.resolve(root, flags.folder ?? '')
  if (folder !== root && sortBunFlags(command).folder === null) {
    throw new Error(
      `BUN_OPTIONS makes Bun run in ${getDisplayPath(folder, root)}; take --cwd out of it and run mootant in that folder, with a configuration file of its own there.`,
    )
  }
  let groups = new Set<number>()
  /**
   * Stops the processes of the session that still run, spares too.
   */
  function stopGroups(): void {
    for (let pid of groups) {
      stopProcessGroup(pid)
    }
  }
  context.signal?.addEventListener('abort', stopGroups, { once: true })
  let directory = path.join(realpathSync(context.workDirectory), 'bun')
  mkdirSync(path.join(directory, 'report'), { recursive: true })
  let start = { directory, context, groups, env }
  let bun = findBun(root, project, command.binary)
  let runtime = await prepareBun(start, bun, flags)
  let order = await listBunTestFiles(start, runtime, flags)
  let workers = Math.max(
    1,
    context.concurrency ?? flags.processes ?? availableParallelism() - 1,
  )
  let pipe = process.platform !== 'win32'
  let state: BunState = {
    inputs: {
      tsconfigs: new Map(),
      packages: new Map(),
      sources: new Map(),
      paths: new Map(),
    },
    invocations: new WeakMap(),
    children: new Map(),
    warnings: new Map(),
    modules: new Map(),
    served: new Set(),
    dry: new Map(),
    plan: null,
    reports: 0,
    odd: null,
    count: 0,
  }
  let handle: BunHandle = {
    slots:
      flags.parallel ?
        new Set(Array.from({ length: workers }, (_, index) => index + 1))
      : null,
    args: [
      ...flags.before,
      'test',
      ...flags.after,
      `--config=${runtime.unitConfig}`,
    ],
    spares: pipe && prefork ? getSpareLimit(workers) : 0,
    isolation: flags.isolation,
    node: runtime.binary,
    commonjs: false,
    context,
    runtime,
    restore,
    workers,
    groups,
    order,
    state,
    pipe,
    env,
  }
  let setup = runtime.setup.filter(
    file => !file.split(path.sep).includes('node_modules'),
  )
  return {
    close: () => {
      stopGroups()
      groups.clear()
      let { warnings, odd } = state
      let children = new Map(
        context.files.flatMap(({ file }): [string, string][] => {
          let test = state.children.get(file)
          return test === undefined ? [] : [[file, test]]
        }),
      )
      return Promise.resolve([
        ...warnings.values(),
        ...(children.size === 0 ? [] : [describeChildFiles(children, root)]),
        ...(odd === null ? [] : [describeOddUnits(odd, runtime.version)]),
      ])
    },
    cacheInputs: () =>
      Promise.resolve(
        getBunCacheInputs({
          set: { ...command.env, ...options.env },
          runtime,
          project,
          flags,
          root,
          bun,
        }),
      ),
    runIsolated: (plan, onUnitFacts) => runIsolated(handle, plan, onUnitFacts),
    diagnostics: [...command.diagnostics, ...flags.diagnostics],
    listTestFiles: () => Promise.resolve([...order, ...setup]),
    dryRun: request => runDry(handle, request),
    version: runtime.version,
    workers,
  }
}
