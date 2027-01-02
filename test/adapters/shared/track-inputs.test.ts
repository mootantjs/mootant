import { describe, expect, it, vi } from 'vitest'
import path from 'node:path'

import { trackEnvironment } from '../../../adapters/shared/track-environment'
import { trackFileReads } from '../../../adapters/shared/track-file-reads'
import { trackInputs } from '../../../adapters/shared/track-inputs'

vi.mock(import('../../../adapters/shared/track-environment'), () => ({
  trackEnvironment: vi.fn(() => process.env),
}))

vi.mock(import('../../../adapters/shared/track-file-reads'), () => ({
  trackFileReads: vi.fn<(receiver: unknown) => void>(),
}))

/**
 * Gives the path of a file in the project root.
 *
 * @param name - Path relative to the root.
 * @returns Absolute path.
 */
function file(name: string): string {
  return path.join(path.resolve('/project'), name)
}

describe('trackInputs', () => {
  it('records the files that count, changed files and variables until it stops', () => {
    let root = path.resolve('/project')
    let options = { ignored: ['RUNNER_VARIABLE'] }
    let inputs = trackInputs(
      { directory: path.resolve('/work'), root },
      options,
    )
    let receiver = vi.mocked(trackFileReads).mock.calls[0]![0]!
    let [received, record] = vi.mocked(trackEnvironment).mock.calls[0]!
    receiver.read(file('b.json'))
    receiver.read(file('a.json'))
    receiver.read(root)
    receiver.read(path.resolve('/other/c.json'))
    receiver.read(path.resolve('/work/switched/0.json'))
    receiver.read(file('node_modules/x/index.js'))
    receiver.change(file('a.json'))
    receiver.change(file('out/new.txt'))
    receiver.write(file('out/new.txt'))
    receiver.read(file('out/new.txt'))
    record!('B')
    record!('A')

    expect(received).toStrictEqual({ ...options, skipped: inputs.skipped })
    expect(inputs.real).toBe(process.env)
    expect([...inputs.files]).toStrictEqual([
      file('b.json'),
      file('a.json'),
      root,
      path.resolve('/other/c.json'),
      file('node_modules/x/index.js'),
    ])
    expect(
      ['a.json', 'b.json', 'out/new.txt'].map(name => inputs.owns(file(name))),
    ).toStrictEqual([false, false, true])
    expect(inputs.stop()).toStrictEqual({
      files: [
        path.resolve('/other/c.json'),
        root,
        file('a.json'),
        file('b.json'),
        file('node_modules/x/index.js'),
      ],
      modified: [root, file('a.json')],
      environment: ['A', 'B'],
      writes: true,
    })
    expect(vi.mocked(trackFileReads)).toHaveBeenLastCalledWith(null)
    expect(vi.mocked(trackEnvironment)).toHaveBeenLastCalledWith(
      { ...options, skipped: inputs.skipped },
      null,
    )
  })

  it('returns what was read as stop does, and hands each variable and file read for the first time after follow to its receiver, with no read held back by a listing', () => {
    let options = { ignored: [] }
    let inputs = trackInputs(
      { directory: path.resolve('/work'), root: path.resolve('/project') },
      options,
    )
    let receiver = vi.mocked(trackFileReads).mock.lastCall![0]!
    let record = vi.mocked(trackEnvironment).mock.lastCall![1]!
    let calls = vi.mocked(trackEnvironment).mock.calls.length
    let received: { environment: string[]; files: string[] }[] = []
    receiver.read(file('a.json'))
    record('A')
    let read = inputs.follow(late => {
      received.push(late)
    })
    receiver.read(file('a.json'))
    receiver.read(file('b.json'))
    receiver.read(file('b.json'))
    record('A')
    record('B')
    record('B')

    expect(read).toStrictEqual({
      files: [file('a.json')],
      environment: ['A'],
      writes: false,
      modified: [],
    })
    expect(vi.mocked(trackEnvironment).mock.calls.slice(calls)).toStrictEqual([
      [{ ...options, skipped: inputs.skipped, late: true }, record],
    ])
    expect(received).toStrictEqual([
      { files: [file('b.json')], environment: [] },
      { environment: ['B'], files: [] },
    ])
    expect(inputs.stop()).toStrictEqual({
      files: [file('a.json'), file('b.json')],
      environment: ['A', 'B'],
      writes: false,
      modified: [],
    })
  })

  it('takes in what the code reads and changes in another way than through node:fs', () => {
    let inputs = trackInputs(
      { directory: path.resolve('/work'), root: path.resolve('/project') },
      { ignored: [] },
    )
    let received: string[][] = []
    inputs.read(file('a.json'))
    inputs.change(file('a.json'))
    inputs.write(file('made.json'))
    inputs.read(file('made.json'))
    inputs.read(path.resolve('/work/0.json'))
    inputs.follow(({ files }) => {
      received.push(files)
    })
    inputs.read(file('late.json'))

    expect(received).toStrictEqual([[file('late.json')]])
    expect(inputs.owns(file('made.json'))).toBe(true)
    expect(inputs.stop()).toStrictEqual({
      files: [file('a.json'), file('late.json')],
      modified: [file('a.json')],
      environment: [],
      writes: true,
    })
  })

  it('tells at any time whether the code changed a path that counts, where the next run of it finds the change', () => {
    let root = path.resolve('/project')
    /**
     * Records changes in a tracking of their own.
     *
     * @param make - Makes the changes known.
     * @returns Whether one of them counts, and what the end tells of it.
     */
    function change(
      make: (inputs: ReturnType<typeof trackInputs>) => void,
    ): boolean[] {
      let inputs = trackInputs(
        { directory: path.resolve('/work'), root },
        { ignored: [] },
      )
      let before = inputs.writes()
      make(inputs)
      return [before, inputs.writes(), inputs.stop().writes]
    }

    expect({
      own: change(inputs => {
        let [receiver] = vi.mocked(trackFileReads).mock.lastCall!
        receiver!.create(file('temp-1a2b'))
        inputs.change(file('temp-1a2b/deep/a.json'))
        inputs.change(file('temp-1a2b'))
      }),
      beside: change(inputs => {
        let [receiver] = vi.mocked(trackFileReads).mock.lastCall!
        receiver!.create(file('temp-1a2b'))
        inputs.change(file('temp-1a2b.json'))
      }),
      cache: change(inputs => {
        inputs.change(file('node_modules/.cache/tool/a.json'))
        inputs.change(path.resolve('/work/out/0.jsonl'))
      }),
      fixed: change(inputs => {
        inputs.change(file('out/a.json'))
        inputs.change(file('node_modules/.cache/tool/a.json'))
      }),
      elsewhere: change(inputs => {
        inputs.change(path.resolve('/other/a.lock'))
      }),
      read: change(inputs => {
        inputs.read(file('a.json'))
      }),
    }).toStrictEqual({
      elsewhere: [false, true, true],
      cache: [false, false, false],
      beside: [false, true, true],
      read: [false, false, false],
      fixed: [false, true, true],
      own: [false, false, false],
    })
  })

  it('hands the skipped names to each call of the tracking, which leaves their reads out', () => {
    let inputs = trackInputs(
      { directory: path.resolve('/work'), root: path.resolve('/project') },
      { ignored: [] },
    )
    inputs.follow(() => {})
    inputs.stop()
    let calls = vi.mocked(trackEnvironment).mock.calls.slice(-3)

    expect(calls.map(([options]) => options.skipped)).toStrictEqual([
      inputs.skipped,
      inputs.skipped,
      inputs.skipped,
    ])
    expect(calls[0]![0].skipped).toBe(inputs.skipped)
  })

  it('takes no code for one that changes databases where the process lists no modules', async () => {
    let list = Object.getOwnPropertyDescriptor(process, 'moduleLoadList')!
    Reflect.deleteProperty(process, 'moduleLoadList')
    vi.resetModules()
    let fresh = await import('../../../adapters/shared/track-inputs')
    Object.defineProperty(process, 'moduleLoadList', list)
    let inputs = fresh.trackInputs(
      { directory: path.resolve('/work'), root: path.resolve('/project') },
      { ignored: [] },
    )

    expect(inputs.writes()).toBe(false)
  })

  it('takes code that loaded node:sqlite for one that changes files, as its databases go past node:fs', () => {
    let inputs = trackInputs(
      { directory: path.resolve('/work'), root: path.resolve('/project') },
      { ignored: [] },
    )
    let before = inputs.writes()
    let sqlite = process.getBuiltinModule('node:sqlite') as unknown

    expect(before).toBe(false)
    expect(inputs.writes()).toBe(sqlite !== undefined)
    expect(inputs.stop().writes).toBe(sqlite !== undefined)
  })
})
