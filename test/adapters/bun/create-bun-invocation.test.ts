import { afterEach, describe, expect, it } from 'vitest'
import { rm } from 'node:fs/promises'
import path from 'node:path'

import type { BunHandle } from '../../../adapters/bun/types/bun-handle'

import { createBunInvocation } from '../../../adapters/bun/create-bun-invocation'
import { createBunHandle } from '../../helpers/create-bun-handle'

/**
 * Session of the current test.
 */
let handle: BunHandle

describe('createBunInvocation', () => {
  afterEach(async () => {
    await rm(handle.context.workDirectory, { recursive: true, force: true })
  })

  it('gives each process the arguments of the session and a report of its own', async () => {
    handle = await createBunHandle({ switched: [], files: [] })
    let invocations = [createBunInvocation(handle), createBunInvocation(handle)]

    expect(invocations).toStrictEqual(
      ['1.xml', '2.xml'].map(name => {
        let report = path.join(handle.context.workDirectory, 'report', name)
        return {
          args: ['test', '--reporter=junit', `--reporter-outfile=${report}`],
          report,
        }
      }),
    )
    expect(handle.args).toStrictEqual(['test'])
  })
})
