import { describe, expect, it, vi } from 'vitest'

import type { VitestHandle } from '../../../adapters/vitest/types/vitest-session-state'

import { collectDependencies } from '../../../adapters/vitest/collect-dependencies'
import { getFileHash } from '../../../adapters/vitest/worker/get-file-hash'
import { readUnitInputs } from '../../../adapters/vitest/read-unit-inputs'

vi.mock(import('../../../adapters/vitest/collect-dependencies'), () => ({
  collectDependencies: vi.fn(({ reported }: { reported?: string[] | null }) =>
    Promise.resolve(
      reported === null ? null : (
        {
          globs: reported!.filter(id => id.includes('globs')),
          files: ['/p/a.test.ts'],
        }
      ),
    ),
  ),
}))

/**
 * Test file and project of the unit.
 */
const UNIT = {
  tsconfigs: new Map<string, string[]>(),
  file: '/p/a.test.ts',
  project: 'web',
}

/**
 * What the test file of the unit depended on in the dry run.
 */
const KNOWN = ['/p/a.test.ts', '/p/src/a.ts']

/**
 * Makes a session whose dry run loaded a module with globbed files in the test
 * file of the unit, and one more in another project.
 *
 * @param getProjectByName - Finds a project of Vitest.
 * @returns The session.
 */
function createHandle(getProjectByName: () => unknown): VitestHandle {
  return {
    state: {
      linked: new Map([
        [getFileHash(UNIT.file, ''), new Set(['/p/src/other-globs.ts'])],
        [getFileHash(UNIT.file, 'web'), new Set(['/p/src/globs.ts'])],
      ]),
      dependencies: new Map([[getFileHash(UNIT.file, 'web'), KNOWN]]),
      globs: new Map([['/p/src/globs.ts', false]]),
    },
    vitest: { getProjectByName },
  } as never
}

describe('readUnitInputs', () => {
  it('collects the dependencies of a unit in its project', async () => {
    let project = { name: 'web' }
    let getProjectByName = vi.fn(() => project)
    let handle = createHandle(getProjectByName)

    await expect(
      readUnitInputs(handle, UNIT, {
        dependencies: ['/p/src/a.ts?v=1'],
        environment: ['MODE'],
        filtered: false,
      }),
    ).resolves.toStrictEqual({ environment: ['MODE'], dependencies: KNOWN })
    expect(getProjectByName).toHaveBeenCalledWith('web')
    expect(collectDependencies).toHaveBeenCalledWith({
      reported: ['/p/src/a.ts?v=1'],
      tsconfigs: UNIT.tsconfigs,
      globs: handle.state.globs,
      file: '/p/a.test.ts',
      project,
    })
  })

  it('shares the list of the dry run with a unit that depended on nothing else', async () => {
    let handle = createHandle(() => null)
    let report = { dependencies: [], environment: [], filtered: false }
    let [shared, own] = await Promise.all(
      ['web', ''].map(project =>
        readUnitInputs(handle, { ...UNIT, project }, report),
      ),
    )

    expect(shared!.dependencies).toBe(KNOWN)
    expect(own!.dependencies).toStrictEqual(['/p/a.test.ts'])
  })

  it('gives no inputs without a report, for one that cannot tell them, and after an error that onUnhandledError decided', async () => {
    let handle = createHandle(() => null)

    await expect(readUnitInputs(handle, UNIT, undefined)).resolves.toBeNull()
    await expect(
      readUnitInputs(handle, UNIT, {
        dependencies: null,
        environment: [],
        filtered: false,
      }),
    ).resolves.toBeNull()
    await expect(
      readUnitInputs(handle, UNIT, {
        dependencies: ['/p/src/a.ts?v=1'],
        environment: [],
        filtered: true,
      }),
    ).resolves.toBeNull()
  })

  it('gives inputs to a unit that loads a module with globbed files only when its test file loaded it in the dry run', async () => {
    let handle = createHandle(() => null)
    let answers = await Promise.all(
      [
        { dependencies: ['/p/src/globs.ts'], project: 'web' },
        { dependencies: ['/p/src/globs.ts'], project: '' },
        {
          dependencies: ['/p/src/globs.ts', '/p/src/new-globs.ts'],
          project: 'web',
        },
        { dependencies: ['/p/src/globs.ts'], project: 'unknown' },
      ].map(({ dependencies, project }) =>
        readUnitInputs(
          handle,
          { ...UNIT, project },
          { environment: [], filtered: false, dependencies },
        ),
      ),
    )

    expect(answers.map(answer => answer !== null)).toStrictEqual([
      true,
      false,
      false,
      false,
    ])
  })
})
