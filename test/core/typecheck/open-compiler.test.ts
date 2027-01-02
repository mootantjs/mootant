import type { ChildProcess } from 'node:child_process'

import {
  hasSubscribers,
  unsubscribe,
  subscribe,
  channel,
} from 'node:diagnostics_channel'
import { setImmediate as nextTurn } from 'node:timers/promises'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { writeFile, mkdtemp, rm } from 'node:fs/promises'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { tmpdir } from 'node:os'
import path from 'node:path'

import type { NativeTypescriptApi } from '../../../types/source/native-typescript-api'

import { openCompiler } from '../../../core/typecheck/open-compiler'

/**
 * Code of a process that runs until something ends it.
 */
const RUN = 'setInterval(() => {}, 1000)'

/**
 * Processes the tests start.
 */
let children: ChildProcess[] = []

/**
 * Creates a stand-in for the API that starts and ends a process as the API
 * does.
 *
 * @param file - File to start.
 * @param script - Code to run when the file is Node.js.
 * @param failure - Error the API throws once it asked for the process.
 * @returns The API and the spy of its `close`.
 */
function createStandIn(
  file: string,
  script: string,
  failure?: Error,
): { close: ReturnType<typeof vi.fn>; typescript: NativeTypescriptApi } {
  let close = vi.fn()
  return {
    typescript: {
      API: class {
        public close = close

        public constructor() {
          let child = startCompiler(file, script)
          close.mockImplementation(() => {
            child.stdout!.destroy()
            child.stdin!.destroy()
            child.kill()
          })
          if (failure !== undefined) {
            throw failure
          }
        }
      },
    } as never,
    close,
  }
}

/**
 * Starts a process with the command line that the API gives its compiler. One
 * that does not start never gets a signal, also when a test fails, since
 * Node.js 20 and 22 may send it to the whole process group.
 *
 * @param file - File to start.
 * @param script - Code to run when the file is Node.js.
 * @returns The process.
 */
function startCompiler(file: string, script: string): ChildProcess {
  let child = spawn(
    file,
    ['-e', script, '--', '--api', '--cwd', '/project', '--callbacks='],
    { stdio: ['pipe', 'pipe', 'inherit'] },
  )
  let kill = vi.spyOn(child, 'kill')
  if (child.pid === undefined) {
    kill.mockReturnValue(false)
  }
  children.push(child)
  return child
}

describe('openCompiler', () => {
  afterEach(() => {
    for (let child of children) {
      child.kill('SIGKILL')
    }
    children = []
  })

  it('ends the compiler through its API alone', async () => {
    let { typescript, close } = createStandIn(process.execPath, RUN)
    let compiler = openCompiler(typescript, '/project')
    let [child] = children

    expect(hasSubscribers('child_process')).toBe(false)
    expect(() => {
      compiler.ensureOpen()
    }).not.toThrow()

    compiler.close()
    let [, signal] = (await once(child!, 'exit')) as [null, string]

    expect(close).toHaveBeenCalledExactlyOnceWith()
    expect(child!.kill).toHaveBeenCalledExactlyOnceWith()
    expect(signal).toBe('SIGTERM')
  })

  it('leaves the process of another listener alone that starts along with the compiler', async () => {
    /**
     * Starts a process of its own for the first one, as a monitor may.
     */
    function startHelper(): void {
      unsubscribe('child_process', startHelper)
      let helper = spawn(process.execPath, ['-e', RUN], { stdio: 'pipe' })
      vi.spyOn(helper, 'kill')
      children.push(helper)
    }
    subscribe('child_process', startHelper)
    let { typescript, close } = createStandIn(process.execPath, RUN)
    let compiler = openCompiler(typescript, '/project')
    let [helper, child] = children
    let listeners = helper!.listenerCount('error')
    compiler.close()
    await once(child!, 'exit')

    expect(close).toHaveBeenCalledExactlyOnceWith()
    expect(helper!.kill).not.toHaveBeenCalled()
    expect([helper!.exitCode, helper!.signalCode]).toStrictEqual([null, null])
    expect(listeners).toBe(0)
  })

  it('watches the compiler and not the process of another listener', async () => {
    let { typescript, close } = createStandIn(process.execPath, '')
    let compiler = openCompiler(
      {
        ...typescript,
        API: class extends typescript.API {
          public constructor(settings: { cwd: string }) {
            children.push(spawn(process.execPath, ['-e', RUN, '/project']))
            super(settings)
          }
        },
      },
      '/project',
    )
    await once(children[1]!, 'exit')

    expect(() => {
      compiler.ensureOpen()
    }).toThrow('The compiler has ended.')

    compiler.close()

    expect(close).not.toHaveBeenCalled()
  })

  it.each([{ stdout: { destroyed: true } }, { stdin: { destroyed: true } }])(
    'asks nothing of a compiler with %o',
    state => {
      let close = vi.fn()
      let child = {
        spawnargs: ['tsc', '--api', '--cwd', '/project'],
        stdout: { destroyed: false },
        stdin: { destroyed: false },
        on: vi.fn(),
        pid: 1,
        ...state,
      }
      let compiler = openCompiler(
        {
          API: class {
            public close = close

            public constructor() {
              channel('child_process').publish({ process: child })
            }
          },
        } as never,
        '/project',
      )

      expect(() => {
        compiler.ensureOpen()
      }).toThrow('The compiler has ended.')

      compiler.close()

      expect(close).not.toHaveBeenCalled()
    },
  )

  it('throws the error of an API that cannot talk to its compiler, which then ends by itself', async () => {
    let failure = new Error('No pipes.')
    let { typescript } = createStandIn(
      process.execPath,
      'process.stdin.resume()',
      failure,
    )

    expect(() => openCompiler(typescript, '/project')).toThrow(failure)
    await expect(once(children[0]!, 'exit')).resolves.toStrictEqual([0, null])
    expect(children[0]!.kill).not.toHaveBeenCalled()
    expect(hasSubscribers('child_process')).toBe(false)
  })

  it.each([undefined, new TypeError('No pipes.')])(
    'throws when the compiler does not start, sends it no signal and leaves no error event, with %s of the API',
    async failure => {
      let directory = await mkdtemp(path.join(tmpdir(), 'mootant-compiler-'))
      let file = path.join(directory, 'tsc')
      await writeFile(file, '', { mode: 0o644 })
      let { typescript, close } = createStandIn(file, '', failure)

      expect(() => openCompiler(typescript, '/project')).toThrow(
        `${file} does not start. Is it executable?`,
      )
      expect(children[0]!.kill).not.toHaveBeenCalled()
      expect(close).not.toHaveBeenCalled()

      await nextTurn()
      await rm(directory, { recursive: true })
    },
  )

  it.each([
    ['nothing', []],
    ['a process without a command line', [{}]],
    ['a process of another directory', [{ spawnargs: ['tsc', '--api', '/'] }]],
  ])(
    'takes the compiler for open when Node.js tells of %s',
    (_told, processes) => {
      let close = vi.fn(() => {
        throw new Error('write EPIPE')
      })
      let compiler = openCompiler(
        {
          API: class {
            public close = close

            public constructor() {
              for (let process of processes) {
                channel('child_process').publish({ process })
              }
            }
          },
        } as never,
        '/project',
      )

      expect(() => {
        compiler.ensureOpen()
        compiler.close()
      }).not.toThrow()
      expect(close).toHaveBeenCalledExactlyOnceWith()
    },
  )
})
