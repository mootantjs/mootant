import { describe, expect, it, vi } from 'vitest'
import path from 'node:path'

import { trackRuntimeResolves } from '../../../../adapters/jest/worker/track-runtime-resolves'

/**
 * Finds the file of a module as Jest's runtime does, but only for `./data`.
 *
 * @param from - Path of the module that looks for it.
 * @param name - Name of the module.
 * @returns Its path.
 * @throws {Error} For any other name.
 */
function find(from: string, name: string): string {
  if (name === './data') {
    return path.join(path.dirname(from), 'data.json')
  }
  throw new Error(`no ${name}`)
}

/**
 * Configuration of the project of the current test.
 */
let config = { moduleFileExtensions: ['js', 'json'] }

describe('trackRuntimeResolves', () => {
  it.each([
    [
      'the runtime, as before Jest 30.5',
      '_requireResolve',
      (holder: object) => holder,
    ],
    [
      'the part that makes require, as in Jest 30.5',
      'resolve',
      (holder: object) => ({
        _requireResolve: () => 'unused',
        requireBuilder: holder,
      }),
    ],
  ])(
    'reports what the modules of a vm look for through %s',
    (_, key, getRuntime) => {
      let holder: Record<string, unknown> = { [key]: vi.fn(find) }
      let read = vi.fn<(file: string) => void>()
      trackRuntimeResolves(getRuntime(holder), config, {
        owns: () => false,
        read,
      })
      let look = holder[key] as (
        ...given: [string, string, { paths?: string[] }?]
      ) => string
      let from = path.resolve('/p/test/a.test.js')

      expect(look(from, './data')).toBe(path.resolve('/p/test/data.json'))
      expect(() => look(from, './gone')).toThrow('no ./gone')
      expect(() => look(from, './gone', { paths: ['..'] })).toThrow('no ./gone')
      expect(() => look(from, 'left-pad')).toThrow('no left-pad')
      expect(read.mock.calls.map(([file]) => file)).toStrictEqual(
        [
          '/p/test/data.json',
          '/p/test/gone',
          '/p/test/gone.js',
          '/p/test/gone.json',
          '/p/test/gone/package.json',
          '/p/gone',
          '/p/gone.js',
          '/p/gone.json',
          '/p/gone/package.json',
        ].map(name => path.resolve(name)),
      )
    },
  )

  it('keeps what Jest gives for a string of paths, which it takes, and for no name', () => {
    let runtime: Record<string, unknown> = { _requireResolve: vi.fn(find) }
    let read = vi.fn<(file: string) => void>()
    trackRuntimeResolves(runtime, config, { owns: () => false, read })
    let look = runtime['_requireResolve'] as (...given: unknown[]) => string
    let from = path.resolve('/p/test/a.test.js')
    let file = path.resolve('/p/test/data.json')

    expect(look(from, './data', { paths: '.' })).toBe(file)
    expect(() => look(from, './gone', { paths: '.' })).toThrow('no ./gone')
    expect(() => look(from, undefined)).toThrow('no undefined')
    expect(read.mock.calls).toStrictEqual([[file]])
  })

  it('reports nothing beside a file that the code wrote itself', () => {
    let file = path.resolve('/private/tmp/x1/a.js')
    let runtime: Record<string, unknown> = { _requireResolve: () => file }
    let read = vi.fn<(file: string) => void>()
    trackRuntimeResolves(runtime, config, { owns: own => own === file, read })
    let look = runtime['_requireResolve'] as (...given: unknown[]) => string

    expect(look(path.resolve('/p/a.test.js'), path.resolve('/tmp/x1/a'))).toBe(
      file,
    )
    expect(read).not.toHaveBeenCalled()
  })

  it('leaves a runtime without such a function as it is', () => {
    let runtime = {}
    trackRuntimeResolves(runtime, config, {
      owns: () => false,
      read: () => {},
    })

    expect(runtime).toStrictEqual({})
  })
})
