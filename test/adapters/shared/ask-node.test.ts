import { beforeEach, afterEach, describe, expect, it } from 'vitest'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { askNode } from '../../../adapters/shared/ask-node'

/**
 * Directory of the current test.
 */
let directory = ''

/**
 * Asks the running Node with a script.
 *
 * @param script - Script that writes to the file its last argument names.
 * @param node - Node binary, the running one by default.
 * @returns Its answer.
 */
function ask(script: string, node = process.execPath): Promise<unknown> {
  return askNode(node, {
    env: { ...process.env, NODE_OPTIONS: undefined },
    answer: path.join(directory, 'answer.json'),
    flags: ['-e', script, 'first'],
    failure: 'No answer',
  })
}

describe('askNode', () => {
  beforeEach(async () => {
    directory = await mkdtemp(path.join(tmpdir(), 'mootant-ask-'))
  })

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true })
  })

  it('gives the answer that the script writes, whatever it prints', async () => {
    await expect(
      ask(
        'console.log("{"); require("fs").writeFileSync(process.argv[2], JSON.stringify([process.argv[1]]))',
      ),
    ).resolves.toStrictEqual(['first'])
  })

  it('rejects with what the process printed when it fails or gives no answer', async () => {
    await expect(ask('throw new Error("Refused")')).rejects.toThrow(
      /^No answer: [\s\S]*Error: Refused/u,
    )
    await expect(ask('console.log("done")')).rejects.toThrow(
      /^No answer: it ended without an answer[\s\S]*done$/u,
    )
  })

  it('rejects when the binary cannot start', async () => {
    await expect(ask('', path.join(directory, 'node'))).rejects.toThrow(
      /^No answer: spawn .+ ENOENT$/u,
    )
  })
})
