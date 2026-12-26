import { beforeAll, afterAll, describe, expect, it } from 'vitest'
import { realpath, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import type { SlimRunReport } from '../../../types/report/slim-run-report'

import { installMootant } from '../../helpers/install-mootant'
import { writePackage } from '../../helpers/write-package'
import { linkPackage } from '../../helpers/link-package'
import { runScript } from '../../helpers/run-script'

/**
 * Source of the project: a counter that only the hooks of its test check.
 */
const COUNTER = `export let state = { count: 0 }

export function bump(step) {
  state.count += step
}
`

/**
 * Test of the counter. Its hooks set the counter before the test and check it
 * after, and check that the worker keeps the variable of mootant from tests.
 */
const COUNTER_TEST = `import { aroundEach, beforeEach, expect, it } from 'vitest'

import { bump, state } from '../src/counter.js'

beforeEach(() => {
  expect(process.env.MOOTANT_VITEST).toBeUndefined()
  state.count = 1
})

aroundEach(async runTest => {
  await runTest()
  expect(state.count).toBe(3)
})

it('adds the step', () => {
  bump(2)
})
`

/**
 * Temporary directory of the installed package and of the project.
 */
let directory = ''

describe('vitestAdapter', () => {
  beforeAll(async () => {
    directory = await realpath(
      await mkdtemp(path.join(tmpdir(), 'mootant-package-')),
    )
  })

  afterAll(async () => {
    await rm(directory, { recursive: true, force: true })
  })

  it('runs the tests of a project with its own Vitest, hooks included, from the package installed apart from it, as npx installs it', async () => {
    let mootant = await installMootant(path.join(directory, 'npx/node_modules'))
    let project = path.join(directory, 'project')
    await writePackage(
      project,
      { type: 'module', private: true },
      { 'test/counter.test.js': COUNTER_TEST, 'src/counter.js': COUNTER },
    )
    await linkPackage(path.join(project, 'node_modules'), 'vitest')

    let report = JSON.parse(
      await runScript(project, [
        path.join(mootant, 'bin/mootant.js'),
        'run',
        'src',
        '--all',
        '--json',
      ]),
    ) as SlimRunReport

    expect(report.diagnostics).toStrictEqual([])
    expect(report.summary.totalTests).toBe(1)
    expect(
      report.mutants.map(
        mutant => `${mutant.line} ${mutant.mutator} ${mutant.status}`,
      ),
    ).toStrictEqual(['1 number-literal Survived', '4 statement-removal Killed'])
  }, 180_000)
})
