import type { BunConfig } from './types/bun-helper-record'

/**
 * Keys of `[test]` that no process of mootant gets: thresholds of coverage fail
 * a run of one file, a report in the config beats the one of the command line,
 * and repeats and a random order mix up tests of the same name. Bun reads the
 * config after its flags, so no flag could undo them.
 */
const LEFT_OUT_KEYS =
  /^(?:coverage.*|onlyFailures|randomize|reporter|rerunEach|seed)$/u

/**
 * Keys of `[test]` that change what a test file sees, which a listing does not
 * need, as it runs none.
 */
const RUN_KEYS = new Set(['reactCompiler', 'environment', 'globals', 'retry'])

/**
 * Makes the two configs of a session out of the project's, since Bun reads one
 * file: that of a test process, whose preloads are the given ones, and that of
 * the listing, with the lister alone. Neither has the keys of `LEFT_OUT_KEYS`.
 * The first has no `pathIgnorePatterns` either, which would leave out a test
 * file named by its path too, and the second has none of `RUN_KEYS`. Every
 * other setting stays as the project has it.
 *
 * @param config - Config of the project.
 * @param preloads - Modules that each test process preloads, in order.
 * @param lister - Module that lists the test files.
 * @returns Both configs.
 */
export function createBunConfigs(
  config: BunConfig,
  preloads: readonly string[],
  lister: string,
): { list: BunConfig; unit: BunConfig } {
  let kept = Object.entries(config.test ?? {}).filter(
    ([key]) => !LEFT_OUT_KEYS.test(key),
  )
  let unit = kept.filter(([key]) => key !== 'pathIgnorePatterns')
  let list = kept.filter(([key]) => !RUN_KEYS.has(key))
  return {
    unit: {
      ...config,
      test: { ...Object.fromEntries(unit), preload: [...preloads] },
    },
    list: {
      ...config,
      test: { ...Object.fromEntries(list), preload: [lister] },
    },
  }
}
