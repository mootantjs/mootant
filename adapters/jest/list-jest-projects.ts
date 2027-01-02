import path from 'node:path'

import type { JestProjectConfig } from './types/jest-project-config'
import type { Diagnostic } from '../../types/mutant/diagnostic'
import type { JestProject } from './types/jest-project'
import type { JestConfig } from './types/jest-config'

import { getDisplayPath } from '../../core/run/get-display-path'

/**
 * Picks the projects mootant runs, those on Jest's own runner and not on
 * jest-jasmine2, and names them without absolute paths, since `config.id`
 * hashes those: no name when one is kept, else the display name, else the
 * directory relative to the root, with a number added to a name that repeats. A
 * skipped project gets a warning. It and the error name the settings mootant
 * cannot run, with the files Jest resolved them to.
 *
 * @param input - What to read.
 * @param input.config - Resolved configuration.
 * @param input.root - Real path of the project root, as Jest's `rootDir` is
 *   one.
 * @returns The kept projects and the warnings.
 * @throws {Error} When no project is left.
 */
export function listJestProjects(input: { config: JestConfig; root: string }): {
  diagnostics: Diagnostic[]
  projects: JestProject[]
} {
  let checked = input.config.configs.map(config => ({
    unsupported: listUnsupported(config, input.root),
    config,
  }))
  let kept = checked.filter(({ unsupported }) => unsupported.length === 0)
  if (kept.length === 0) {
    let settings = new Set(checked.flatMap(({ unsupported }) => unsupported))
    throw new Error(
      `mootant runs only Jest's own runner with jest-circus, but the Jest configuration sets ${[...settings].join(' and ')}; set jestAdapter({ command }) to run Jest with a configuration that does not.`,
    )
  }
  let names = new Set<string>()
  return {
    diagnostics: checked
      .filter(({ unsupported }) => unsupported.length > 0)
      .map(({ unsupported, config }) => ({
        message: `mootant runs only Jest's own runner with jest-circus, so it skips the Jest project ${config.displayName?.name ?? config.rootDir}, which sets ${unsupported.join(' and ')}.`,
        code: 'config-overridden',
        severity: 'warning',
        column: null,
        line: null,
        file: null,
      })),
    projects: kept.map(({ config }) => ({
      name: kept.length === 1 ? '' : createName(config, input.root, names),
      config,
    })),
  }
}

/**
 * Lists the settings that keep mootant from running a project, a runner that is
 * not Jest's own and jest-jasmine2, with `\` read as `/` in their paths. Any
 * other test framework may wrap jest-circus, so on its own it is not listed;
 * beside such a runner it is, or the next run would stop at it.
 *
 * @param config - Configuration of the project.
 * @param root - Real path of the project root.
 * @returns Each setting with its value, such as `runner to lint.js`, or none
 *   when mootant runs the project.
 */
function listUnsupported(config: JestProjectConfig, root: string): string[] {
  let { testRunner, runner } = config
  let framework = testRunner.replaceAll('\\', '/')
  let own = runner.replaceAll('\\', '/').endsWith('/jest-runner/build/index.js')
  let settings: string[] = []
  if (!own) {
    settings.push(`runner to ${getDisplayPath(runner, root)}`)
  }
  if (
    own ?
      framework.includes('/jest-jasmine2/')
    : !framework.includes('/jest-circus/')
  ) {
    settings.push(`testRunner to ${getDisplayPath(testRunner, root)}`)
  }
  return settings
}

/**
 * Names a project of several and remembers the name.
 *
 * @param config - Configuration of the project.
 * @param root - Real path of the project root.
 * @param names - Names taken so far, filled here.
 * @returns A name no other project has.
 */
function createName(
  config: JestProjectConfig,
  root: string,
  names: Set<string>,
): string {
  let base =
    config.displayName?.name ??
    path.relative(root, config.rootDir).replaceAll(path.sep, '/')
  let name = base
  for (let index = 1; names.has(name); index++) {
    name = `${base}-${index}`
  }
  names.add(name)
  return name
}
