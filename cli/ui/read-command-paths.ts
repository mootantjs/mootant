import path from 'node:path'

import { loadConfig } from '../../core/config/load-config'

/**
 * Reads the paths a run of the command line covers, as `runMutants` takes them:
 * the paths of the command line from the working directory, else the
 * `run.paths` of the configuration from its directory.
 *
 * @param options - Paths and configuration file of the command line.
 * @param options.paths - Paths of the command line.
 * @param options.config - Configuration file of the command line, if any.
 * @param cwd - Working directory.
 * @returns Absolute paths of the files and folders the command covers.
 */
export async function readCommandPaths(
  options: { config?: string; paths: string[] },
  cwd: string,
): Promise<string[]> {
  if (options.paths.length > 0) {
    return options.paths.map(entry => path.resolve(cwd, entry))
  }
  let loaded = await loadConfig(options.config, cwd)
  let root = loaded?.directory ?? cwd
  return (loaded?.config.run?.paths ?? []).map(entry =>
    path.resolve(root, entry),
  )
}
