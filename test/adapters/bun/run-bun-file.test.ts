import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { writeFile, readdir, rm } from 'node:fs/promises'
import path from 'node:path'

import type { BunOutcome } from '../../../adapters/bun/types/bun-outcome'
import type { BunHandle } from '../../../adapters/bun/types/bun-handle'

import { startBunProcess } from '../../../adapters/bun/start-bun-process'
import { REACHED_MARKER } from '../../../adapters/bun/reached-marker'
import { createBunHandle } from '../../helpers/create-bun-handle'
import { runBunFile } from '../../../adapters/bun/run-bun-file'
import { createBunCase } from '../../helpers/create-bun-case'
import { createBunEnd } from '../../helpers/create-bun-end'

/**
 * Report of a file with one test.
 */
const REPORT =
  '<testsuites name="bun test"><testsuite name="a.test.ts"><testcase name="a" time="0.001" line="1" /></testsuite></testsuites>'

/**
 * Session of the current test, whose processes run in Node.
 */
let handle: BunHandle

/**
 * Writes what the test processes of the session run in place of `bun test`. The
 * script has its unit as `unit`, writes a record with `record`, the report with
 * `report` and a line to standard error with `print`.
 *
 * @param body - What the script does.
 */
async function writeScript(body: string): Promise<void> {
  await writeFile(
    path.join(handle.context.workDirectory, 'test.js'),
    `
let { appendFileSync, existsSync, readFileSync, writeFileSync } = require('node:fs')
let { setTimeout: wait } = require('node:timers/promises')
let { MOOTANT_UNIT_FD, MOOTANT_UNIT } = process.env
let unit = JSON.parse(MOOTANT_UNIT ?? readFileSync(Number(MOOTANT_UNIT_FD), 'utf8'))
let line = String.fromCharCode(10)
let record = entry => appendFileSync(unit.out, JSON.stringify(entry) + line)
let print = text => process.stderr.write(text + line)
let flag = '--reporter-outfile='
let words = process.argv.slice(2)
let report = text => writeFileSync(words.find(word => word.startsWith(flag)).slice(flag.length), text)
void (async () => {
${body}
})()
`,
  )
}

/**
 * Runs `/p/a.test.ts` without a mutant in the session.
 *
 * @param input - A spare process, if any.
 * @returns What the process left behind.
 */
function run(
  input: Pick<Parameters<typeof runBunFile>[1], 'spare'> = {},
): Promise<BunOutcome> {
  return runBunFile(handle, {
    deadline: watch => watch.last + 10_000,
    recorder: '/m/record-child.js',
    file: '/p/a.test.ts',
    plan: '/w/plan.json',
    hitLimit: null,
    nodeTest: true,
    mutant: null,
    mode: 'dry',
    bail: false,
    only: null,
    ...input,
  })
}

describe('runBunFile', () => {
  beforeEach(async () => {
    handle = await createBunHandle({ files: ['/p/a.test.ts'], switched: [] })
    handle.context.root = handle.context.workDirectory
    handle.node = process.execPath
    handle.pipe = true
  })

  afterEach(async () => {
    await rm(handle.context.workDirectory, { recursive: true, force: true })
  })

  it.each([true, false])(
    'gives a process its unit and reads its records, its report and its errors, with a pipe for the unit: %j',
    async pipe => {
      let output: [string, string | null][] = []
      handle.pipe = pipe
      handle.restore = { MODE: 'x' }
      handle.context.onOutput = (text, file) => {
        output.push([text, file])
      }
      await writeScript(`
record({ kind: 'start', time: 0, early: [] })
record({ kind: 'given', unit, words: words.slice(2) })
print(['error: boom', '(fail) a'].join(line))
report(${JSON.stringify(REPORT)})
`)

      let outcome = await run()

      expect(outcome).toMatchObject({
        errors: { reason: 'error: boom', outside: null, count: 1, early: 1 },
        cases: [createBunCase('a')],
        signal: null,
        hung: false,
        code: 0,
      })
      expect(outcome.records[1]).toStrictEqual({
        unit: {
          directory: handle.context.workDirectory,
          root: handle.context.workDirectory,
          out: expect.any(String) as string,
          recorder: '/m/record-child.js',
          restore: { MODE: 'x' },
          file: '/p/a.test.ts',
          plan: '/w/plan.json',
          commonjs: false,
          plugins: false,
          nodeTest: true,
          hitLimit: null,
          mutant: null,
          bail: false,
          mode: 'dry',
          only: null,
          slot: null,
        },
        words: ['/p/a.test.ts'],
        kind: 'given',
      })
      expect(output).toStrictEqual([
        ['error: boom\n(fail) a\n', '/p/a.test.ts'],
      ])
      expect(handle.state.reports).toBe(1)
      await expect(
        readdir(path.join(handle.context.workDirectory, 'report')),
      ).resolves.toStrictEqual([])
    },
  )

  it('counts no failure that the tests print to standard output', async () => {
    let output: string[] = []
    handle.context.onOutput = text => {
      output.push(text)
    }
    await writeScript(`
process.stdout.write('(fail) of a reporter' + line)
print('(fail) a')
`)

    let { errors } = await run()

    expect(errors).toMatchObject({ count: 1, early: 1 })
    expect(output.toSorted()).toStrictEqual([
      '(fail) a\n',
      '(fail) of a reporter\n',
    ])
  })

  it('tells the process that the project has preloads, whose plugins can serve files', async () => {
    handle.runtime = { ...handle.runtime, preloads: ['./setup.ts'] }
    await writeScript(`record({ kind: 'given', plugins: unit.plugins })`)

    let { records } = await run()

    expect(records).toMatchObject([{ kind: 'given', plugins: true }])
  })

  it('gives each process the lowest number that no running one has, and takes it back at its end', async () => {
    handle.slots = new Set([1, 2, 3])
    await writeScript(`
record({ kind: 'given', slot: unit.slot })
while (!existsSync(__dirname + '/go')) await wait(5)
`)
    let running = [run(), run()]

    expect(handle.slots).toStrictEqual(new Set([3]))

    await writeFile(path.join(handle.context.workDirectory, 'go'), '')
    let outcomes = await Promise.all(running)
    let last = await run()

    expect([...outcomes, last].map(({ records }) => records[0])).toMatchObject([
      { slot: 1 },
      { slot: 2 },
      { slot: 1 },
    ])
    expect(handle.slots).toStrictEqual(new Set([1, 2, 3]))
  })

  it('joins what the process recorded after its end', async () => {
    let late = { environment: [], covers: ['m'], kind: 'late', files: [] }
    await writeScript(`
record(${JSON.stringify(createBunEnd({ total: 2, hits: 1 }))})
record(${JSON.stringify({ ...late, hits: 3 })})
`)

    let { records } = await run()

    expect(records).toMatchObject([
      { covers: ['m'], kind: 'end', total: 5, hits: 4 },
    ])
  })

  it('counts the failures before the mark of the reach, which it keeps from the output', async () => {
    let output = ''
    handle.context.onOutput = text => {
      output += text
    }
    await writeScript(`
print('(fail) a')
await wait(50)
print(line + '${REACHED_MARKER}')
await wait(50)
print('(fail) b')
`)

    let { errors, cases } = await run()

    expect(errors).toMatchObject({ count: 2, early: 1 })
    expect(cases).toBeNull()
    expect(output).toBe('(fail) a\n(fail) b\n')
  })

  it('hands the unit to a spare process and reads the report that it was started for', async () => {
    await writeScript(`
record({ kind: 'given', file: unit.file, pid: process.pid })
print('(fail) a')
report(${JSON.stringify(REPORT)})
`)
    let spare = startBunProcess(handle, '/p/a.test.ts')
    startBunProcess(handle, '/p/b.test.ts').kill('SIGKILL')

    let { records, errors, cases } = await run({ spare })

    expect(records).toMatchObject([
      { file: '/p/a.test.ts', pid: spare.pid, kind: 'given' },
    ])
    expect(cases).toStrictEqual([createBunCase('a')])
    expect(errors.count).toBe(1)
    await expect(
      readdir(path.join(handle.context.workDirectory, 'report')),
    ).resolves.toStrictEqual([])
  })

  it('keeps the beginning of what a process prints without an end', async () => {
    await writeScript(`
print('(fail) a')
print('(fail) b')
print('x'.repeat(16_100_000))
print('(fail) c')
`)

    let { errors } = await run()

    expect(errors.count).toBe(2)
  })

  it('starts no process once the run was interrupted, and makes no report for one', async () => {
    let controller = new AbortController()
    handle.context = { ...handle.context, signal: controller.signal }
    controller.abort(new Error('Interrupted'))

    await expect(run()).rejects.toThrow('Interrupted')
    expect(handle.state).toMatchObject({ reports: 0, count: 0 })
  })

  it('stops a process at its deadline and tells what it wrote', async () => {
    await writeScript(`
record({ kind: 'start', time: 0, early: [] })
setInterval(() => {}, 1000)
`)
    let stop = vi.fn((watch: { spawned: number; last: number }) =>
      watch.last > watch.spawned ? watch.last : watch.last + 10_000,
    )

    let outcome = await runBunFile(handle, {
      file: '/p/a.test.ts',
      plan: '/w/plan.json',
      hitLimit: null,
      nodeTest: true,
      deadline: stop,
      recorder: null,
      mutant: null,
      mode: 'dry',
      bail: false,
      only: null,
    })

    expect(outcome).toMatchObject({ cases: null, code: null, hung: true })
    expect(outcome.records).toHaveLength(1)
  })
})
