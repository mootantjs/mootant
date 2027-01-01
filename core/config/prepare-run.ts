import path from 'node:path'

import type { RunConfig } from '../../types/config/run-config'
import type { PreparedMutators } from './prepare-mutators'

import { prepareMutators } from './prepare-mutators'
import { getConfigHash } from './get-config-hash'
import { loadConfig } from './load-config'

/**
 * Mutators, settings, root, configuration file and run settings of a run.
 */
interface RunSetup extends PreparedMutators {
  /**
   * Absolute path of the configuration file, or null without one.
   */
  file: string | null

  /**
   * Hash of the mutators and settings (`getConfigHash`).
   */
  configHash: string

  /**
   * Presets the run extends, joined for reports.
   */
  preset: string

  /**
   * Settings of `mootant run` from the configuration, or an empty object.
   */
  run: RunConfig

  /**
   * Directory that display paths and mutant ids are relative to: the directory
   * of the configuration file, or the working directory without one.
   */
  root: string
}

/**
 * Options of a run that decide its mutators and its root.
 */
interface RunOptions {
  /**
   * Path of the configuration file given with `--config`, or undefined to
   * search for one.
   */
  config?: string

  /**
   * Preset given with `--preset`, which replaces the `extends` of the
   * configuration.
   */
  preset?: string

  /**
   * Working directory of the run.
   */
  cwd: string
}

/**
 * Prepares a run: loads the configuration and prepares its mutators (see
 * `prepareMutators`) with the presets the run extends: `--preset`, else the
 * configuration's `extends`, else `recommended`.
 *
 * @param options - Configuration path, preset and working directory.
 * @returns Active mutators, settings and their hash, known ids, plugins,
 *   presets, root, configuration file and run settings of the run.
 * @throws Error - When the configuration or a plugin cannot be loaded or is
 *   invalid, or a preset or mutator id is unknown.
 */
export async function prepareRun(options: RunOptions): Promise<RunSetup> {
  let { cwd } = options
  let loaded = await loadConfig(options.config, cwd)
  let config = loaded?.config ?? {}
  let extended =
    options.preset === undefined ?
      (config.extends ?? ['recommended'])
    : [options.preset]
  let prepared = prepareMutators(
    { ...config, extends: extended },
    loaded === null ? 'the configuration' : path.relative(cwd, loaded.file),
  )
  return {
    ...prepared,
    configHash: getConfigHash(prepared),
    root: loaded?.directory ?? cwd,
    preset: extended.join(', '),
    file: loaded?.file ?? null,
    run: config.run ?? {},
  }
}
