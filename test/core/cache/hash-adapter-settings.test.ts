import { describe, expect, it, vi } from 'vitest'

import type { TestAdapter } from '../../../types/adapter/test-adapter'

import { hashAdapterSettings } from '../../../core/cache/hash-adapter-settings'

/**
 * Hashes the settings of an adapter.
 *
 * @param settings - What the adapter tells.
 * @returns The hash, or null when there is none.
 */
function hash(settings: unknown): string | null {
  return hashAdapterSettings({
    getSessionSettings: () => settings,
  } as TestAdapter)
}

describe('hashAdapterSettings', () => {
  it('gives equal settings one hash', () => {
    let expected = hash({ env: { MODE: 'test' }, files: ['a', 'b'] })

    expect(expected).toMatch(/^[\da-f]{64}$/u)
    expect(hash({ env: { MODE: 'test' }, files: ['a', 'b'] })).toBe(expected)
  })

  it.each<[string, unknown]>([
    ['another order of an array', { files: ['b', 'a'] }],
    ['another value', { files: ['a', 'c'] }],
    ['another member', { files: ['a', 'b'], env: {} }],
    ['nothing in them', {}],
  ])('gives settings with %s another hash', (_name, settings) => {
    expect(hash(settings)).toMatch(/^[\da-f]{64}$/u)
    expect(hash(settings)).not.toBe(hash({ files: ['a', 'b'] }))
  })

  it('tells settings apart by the order of their members, as the first match of a list may win', () => {
    let quickFirst: unknown = JSON.parse('{"quick":1,"all":2}')
    let allFirst: unknown = JSON.parse('{"all":2,"quick":1}')

    expect(hash(quickFirst)).not.toBe(hash(allFirst))
  })

  it('calls getSessionSettings on the adapter, as one of a class needs', () => {
    let adapter = {
      getSessionSettings(this: TestAdapter) {
        return [this.name]
      },
      name: 'fake',
    } as TestAdapter

    expect(hashAdapterSettings(adapter)).toBe(hash(['fake']))
  })

  it('gives no hash when the adapter cannot tell its settings', () => {
    expect(hashAdapterSettings({} as TestAdapter)).toBeNull()
    expect(hash(undefined)).toBeNull()
    expect(hash(null)).toBeNull()
    expect(hash({ inner: undefined })).toBeNull()
    expect(hash({ inner: null })).toBeNull()
    expect(hash({ setup: () => 1 })).toBeNull()
    expect(hash(Promise.resolve({ files: ['a'] }))).toBeNull()
    expect(
      hashAdapterSettings({
        getSessionSettings: (): unknown => {
          throw new Error('The adapter did not start yet.')
        },
      } as TestAdapter),
    ).toBeNull()
  })

  it.each<[string, (rejected: Promise<never>) => unknown]>([
    ['the adapter', rejected => rejected],
    ['an adapter that it wraps', rejected => [undefined, { inner: rejected }]],
  ])(
    'handles the rejection of an async getSessionSettings of %s',
    async (_name, tell) => {
      let listener = vi.fn<() => void>()
      process.on('unhandledRejection', listener)
      try {
        expect(hash(tell(Promise.reject(new Error('cannot tell'))))).toBeNull()
        await new Promise(resolve => {
          setImmediate(resolve)
        })
      } finally {
        process.off('unhandledRejection', listener)
      }

      expect(listener).not.toHaveBeenCalled()
    },
  )

  it('reads no getter of settings that it refuses, not even one named then', () => {
    let read = vi.fn<() => undefined>()
    let settings = Object.defineProperty({}, 'then', {
      enumerable: true,
      get: read,
    })

    expect(hash(settings)).toBeNull()
    expect(hash([settings])).toBeNull()
    expect(read).not.toHaveBeenCalled()
  })
})
