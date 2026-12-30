/* Cspell:words mocharc */

import { writeFileSync, mkdirSync } from 'node:fs'
import path from 'node:path'

/**
 * Modules around the one that a cold or warm run mutates.
 */
const NEIGHBORS = 1000

/**
 * Modules in one folder.
 */
const FOLDER_SIZE = 50

/**
 * Test command of a runner and the module its tests import. A config file next
 * to them keeps the runner from finding the one of the checkout above.
 */
const RUNNERS: Record<
  string,
  { config?: [name: string, text: string]; command: string; module: string }
> = {
  jest: {
    config: ['jest.config.js', 'export default { transform: {} }\n'],
    command: 'NODE_OPTIONS=--experimental-vm-modules jest',
    module: '@jest/globals',
  },
  vitest: {
    config: ['vitest.config.js', 'export default {}\n'],
    command: 'vitest run',
    module: 'vitest',
  },
  mocha: {
    config: ['.mocharc.json', '{}\n'],
    command: 'mocha',
    module: 'mocha',
  },
  'node-test': { command: 'node --test', module: 'node:test' },
}

/**
 * Writes the projects that the bench runs mootant in: one for each test runner,
 * with the same module of three mutants and the same test, and one with many
 * modules around them.
 *
 * @param checkout - Checkout whose `node_modules` holds the test runners.
 */
export function writeProjects(checkout: string): void {
  for (let runner of Object.keys(RUNNERS)) {
    writeProject(path.join(checkout, `bench-${runner}`), runner)
  }

  let files = path.join(checkout, 'bench-files')
  writeProject(files, 'node-test')
  for (let index = 0; index < NEIGHBORS; index++) {
    let folder = path.join(
      files,
      'packages',
      String(Math.floor(index / FOLDER_SIZE)),
    )
    mkdirSync(folder, { recursive: true })
    writeFileSync(
      path.join(folder, `offer-${index}.js`),
      `export function qualifies(total) {\n  return total >= ${index}\n}\n`,
    )
  }
}

/**
 * Writes a project with one module and its test. The long timeout keeps a slow
 * machine from turning a verdict into `Timeout`.
 *
 * @param project - Folder of the project.
 * @param runner - Test runner of the project.
 */
function writeProject(project: string, runner: string): void {
  let { command, config, module } = RUNNERS[runner]!
  mkdirSync(path.join(project, 'test'), { recursive: true })
  mkdirSync(path.join(project, 'src'))
  if (config) {
    writeFileSync(path.join(project, config[0]), config[1])
  }
  writeFileSync(
    path.join(project, 'package.json'),
    JSON.stringify({
      mootant: { run: { timeout: { constant: 10_000 } } },
      scripts: { test: command },
      type: 'module',
      private: true,
    }),
  )
  writeFileSync(
    path.join(project, 'src/price.js'),
    `export function isFree(price) {
  return price >= 100
}
`,
  )
  writeFileSync(
    path.join(project, 'test/price.test.js'),
    `import { strictEqual } from 'node:assert'
import { it } from '${module}'

import { isFree } from '../src/price.js'

it('waives delivery on large orders', () => {
  strictEqual(isFree(200), true)
})
`,
  )
}
