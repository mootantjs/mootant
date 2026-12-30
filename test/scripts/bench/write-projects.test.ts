import { beforeEach, afterEach, describe, expect, it } from 'vitest'
import { readFile, mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { writeProjects } from '../../../scripts/bench/write-projects'
import { SCENARIOS } from '../../../scripts/bench/scenarios'

/**
 * Line of a test that depends on the test runner.
 */
const RUNNER_IMPORT = /import \{ it \} from .+/u

describe('writeProjects', () => {
  let checkout: string

  beforeEach(async () => {
    checkout = await mkdtemp(path.join(tmpdir(), 'mootant-bench-test-'))
    writeProjects(checkout)
  })

  afterEach(async () => {
    await rm(checkout, { recursive: true, force: true })
  })

  it('writes the project of every scenario that runs tests', async () => {
    let projects = SCENARIOS.filter(({ command }) => command[0] === 'run').map(
      ({ project }) => project,
    )

    await expect(readdir(checkout)).resolves.toStrictEqual(
      [...new Set(projects)].toSorted(),
    )
  })

  it('gives every project the same module and the same test', async () => {
    let projects = await readdir(checkout)
    let texts = await Promise.all(
      projects.map(async project => {
        let folder = path.join(checkout, project)
        let test = await readFile(
          path.join(folder, 'test/price.test.js'),
          'utf8',
        )
        let source = await readFile(path.join(folder, 'src/price.js'), 'utf8')
        return source + test.replace(RUNNER_IMPORT, '')
      }),
    )

    expect(texts).toStrictEqual(texts.map(() => texts[0]))
  })

  it('puts 1,000 modules around the one of a cold and a warm run', async () => {
    let files = await readdir(path.join(checkout, 'bench-files/packages'), {
      recursive: true,
    })

    expect(files.filter(file => file.endsWith('.js'))).toHaveLength(1000)
  })
})
