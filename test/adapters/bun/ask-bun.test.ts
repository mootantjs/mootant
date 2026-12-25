import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { writeFile, mkdtemp, rm } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import type { BunSessionStart } from '../../../adapters/bun/types/bun-session-start'
import type { BunAnswer } from '../../../adapters/bun/types/bun-answer'

import { stopProcessGroup } from '../../../adapters/shared/stop-process-group'
import { askBun } from '../../../adapters/bun/ask-bun'

/**
 * Temporary directory of the current test.
 */
let directory = ''

/**
 * Process groups of the current session.
 */
let groups = new Set<number>()

/**
 * Asks Node in place of Bun, which answers in the file that `OUT` names.
 *
 * @param script - Code of the process.
 * @param limit - Milliseconds it may take.
 * @param signal - Signal of the context, if any.
 * @returns What the process left behind.
 */
async function ask(
  script: string,
  limit = 10_000,
  signal?: AbortSignal,
): Promise<BunAnswer<unknown>> {
  let out = path.join(directory, 'out.jsonl')
  let start: BunSessionStart = {
    context: {
      workDirectory: directory,
      concurrency: null,
      root: directory,
      files: [],
      signal,
    },
    env: { PATH: process.env['PATH'], MODE: 'session' },
    directory,
    groups,
  }
  return askBun(start, {
    env: { MODE: 'question', OUT: out },
    bun: process.execPath,
    args: ['-e', script],
    limit,
    out,
  })
}

describe('askBun', () => {
  beforeEach(async () => {
    directory = await mkdtemp(path.join(tmpdir(), 'mootant-ask-'))
    groups = new Set()
  })

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true })
  })

  it('gives the records and the output of a process in the root, with the variables of the question over those of the session, and removes the out file', async () => {
    await writeFile(path.join(directory, 'out.jsonl'), '{"kind":"old"}\n')

    await expect(
      ask(`require('node:fs').appendFileSync(
        process.env.OUT,
        JSON.stringify([process.env.MODE, require('node:fs').existsSync('out.jsonl')]) + '\\n',
      )
      console.log('printed')
      process.exitCode = 3`),
    ).resolves.toMatchObject({
      records: [['question', true]],
      printed: 'printed\n',
      hung: false,
      code: 3,
    })
    expect(existsSync(path.join(directory, 'out.jsonl'))).toBe(false)
  })

  it('keeps the end of a long output', async () => {
    let { printed } = await ask(
      `process.stdout.write('-'.repeat(150_000) + 'end')`,
    )

    expect(printed).toHaveLength(100_000)
    expect(printed.endsWith('-end')).toBe(true)
  })

  it('stops the process past its time limit', async () => {
    await expect(
      ask('setInterval(() => {}, 1000)', 100),
    ).resolves.toMatchObject({
      signal: 'SIGKILL',
      records: [],
      hung: true,
      code: null,
    })
  })

  it('runs the process in the groups of the session, which an interrupt stops', async () => {
    let answer = ask('setInterval(() => {}, 1000)')
    await vi.waitFor(() => {
      expect(groups.size).toBe(1)
    })
    stopProcessGroup([...groups][0]!)

    await expect(answer).resolves.toMatchObject({
      signal: 'SIGKILL',
      hung: false,
    })
  })

  it('starts nothing once the run was interrupted, and gives no answer of a process that ran then', async () => {
    let reason = new Error('interrupted')

    await expect(
      ask(
        "require('node:fs').writeFileSync('ran', '')",
        undefined,
        AbortSignal.abort(reason),
      ),
    ).rejects.toThrow(reason)
    expect(existsSync(path.join(directory, 'ran'))).toBe(false)

    let controller = new AbortController()
    let answer = ask('setTimeout(() => {}, 200)', 10_000, controller.signal)
    controller.abort(reason)

    await expect(answer).rejects.toThrow(reason)
  })
})
