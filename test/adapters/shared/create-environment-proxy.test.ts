import { describe, expect, it, vi } from 'vitest'

import type { EnvironmentProxyState } from '../../../adapters/shared/types/environment-proxy-state'

import { createEnvironmentProxy } from '../../../adapters/shared/create-environment-proxy'
import { ENVIRONMENT_SLOT } from '../../../adapters/shared/environment-slot'
import { LISTED_NAMES } from '../../../adapters/shared/listed-names'

/**
 * Creates a state that records into a list.
 *
 * @param names - Receives the names reported.
 * @returns The state, with nothing ignored, no listing under way, and `A`, `B`
 *   and `C` counted by name only.
 */
function createState(names: string[]): EnvironmentProxyState {
  return {
    record: name => {
      names.push(name)
    },
    byName: new Set(['A', 'B', 'C']),
    ignored: new Set(),
    listing: null,
  }
}

/**
 * Lets the current synchronous run end, so a listing of the variables no longer
 * covers the names read after it.
 */
async function nextRun(): Promise<void> {
  await Promise.resolve()
}

describe('createEnvironmentProxy', () => {
  it('reports a name read, tested or asked for its descriptor', () => {
    let names: string[] = []
    let proxy = createEnvironmentProxy({ A: '1' }, createState(names))

    expect(Reflect.get(proxy, 'A')).toBe('1')
    expect(Reflect.has(proxy, 'A')).toBe(true)
    expect(Reflect.has(proxy, 'B')).toBe(false)
    expect(Reflect.getOwnPropertyDescriptor(proxy, 'C')).toBeUndefined()
    expect(names).toStrictEqual(['A', 'A', 'B', 'C'])
  })

  it('writes through to the target and reports nothing', () => {
    let names: string[] = []
    let target: Record<string, string> = {}
    let proxy = createEnvironmentProxy(target, createState(names))

    expect(Reflect.set(proxy, 'A', '1')).toBe(true)
    expect(target).toStrictEqual({ A: '1' })
    expect(names).toStrictEqual([])
  })

  it('gives a name set on an object that inherits from it to that object, as process.env does', () => {
    let names: string[] = []
    let target: Record<string, string> = {}
    let proxy = createEnvironmentProxy(target, createState(names))
    let inheriting = Object.create(proxy) as Record<string, string>
    inheriting['A'] = '1'

    expect(target).toStrictEqual({})
    expect(Object.hasOwn(inheriting, 'A')).toBe(true)
    expect(names).toStrictEqual([])
  })

  it('reports no symbol and no ignored name', () => {
    let names: string[] = []
    let state = createState(names)
    state.ignored = new Set(['IGNORED'])
    let proxy = createEnvironmentProxy({ IGNORED: '1' }, state)

    expect(Reflect.get(proxy, Symbol.iterator)).toBeUndefined()
    expect(Reflect.get(proxy, 'IGNORED')).toBe('1')
    expect(names).toStrictEqual([])
  })

  it('answers that it has the slot, which the target does not', () => {
    let names: string[] = []
    let target = {}
    let proxy = createEnvironmentProxy(target, createState(names))

    expect(Reflect.has(proxy, ENVIRONMENT_SLOT)).toBe(true)
    expect(Reflect.has(proxy, Symbol.iterator)).toBe(false)
    expect(Reflect.has(target, ENVIRONMENT_SLOT)).toBe(false)
    expect(names).toStrictEqual([])
  })

  it('reports each listing and none of its reads, but a variable read by name right after it', async () => {
    let names: string[] = []
    let state = createState(names)
    let proxy = createEnvironmentProxy({ B: '2', A: '1' }, state)

    expect(Object.getOwnPropertyDescriptors(proxy)).toHaveProperty('B')
    expect({ ...proxy }).toStrictEqual({ B: '2', A: '1' })
    expect(names).toStrictEqual(['*', '*'])

    expect(Reflect.get(proxy, 'A')).toBe('1')
    expect(state.listing).not.toBeNull()
    expect(names).toStrictEqual(['*', '*', 'A'])

    await nextRun()

    expect(state.listing).toBeNull()
  })

  it('reports a variable counted by name that code reads in another letter case right after a listing, as Windows lets it', () => {
    let names: string[] = []
    let proxy = createEnvironmentProxy(
      { GITHUB_SHA: '1' },
      {
        ...createState(names),
        byName: new Set(['npm_execpath', 'GITHUB_SHA']),
      },
    )

    expect({ ...proxy }).toHaveProperty('GITHUB_SHA')

    for (let name of ['NPM_EXECPATH', 'GitHub_Sha', 'PATH']) {
      Reflect.get(proxy, name)
    }

    expect(names).toStrictEqual(['*', 'NPM_EXECPATH', 'GitHub_Sha'])
  })

  it('takes the reads of copies of every variable as part of the listing', () => {
    let names: string[] = []
    let proxy = createEnvironmentProxy(
      { C: '3', B: '2', A: '1' },
      createState(names),
    )
    let copy: Record<string, unknown> = {}
    for (let name in proxy) {
      copy[name] = Reflect.get(proxy, name)
    }
    let { B, ...rest } = proxy as Record<string, string>
    let assigned: Record<string, unknown> = {}

    expect(Object.assign(assigned, proxy)).toStrictEqual({
      C: '3',
      B: '2',
      A: '1',
    })
    expect(Object.entries(proxy)).toHaveLength(3)
    expect(Object.values(proxy)).toStrictEqual(['3', '2', '1'])
    expect(copy).toStrictEqual({ C: '3', B: '2', A: '1' })
    expect([B, rest]).toStrictEqual(['2', { C: '3', A: '1' }])
    expect(names).toStrictEqual(['*', 'B', '*', '*', '*', '*'])
  })

  it("takes the names that are not enumerable, as Bun's process.env has some, as no part of a copy, but reports a read of one outside a listing", async () => {
    let names: string[] = []
    let target = Object.defineProperty({ C: '3', B: '2' }, 'A', {
      configurable: true,
      enumerable: false,
      writable: true,
      value: '1',
    })
    let proxy = createEnvironmentProxy(target, createState(names))

    expect({ ...proxy }).toStrictEqual({ C: '3', B: '2' })
    expect(JSON.stringify(proxy)).toBe('{"C":"3","B":"2"}')
    expect(Object.entries(proxy)).toHaveLength(2)

    await nextRun()

    expect(names).toStrictEqual(['*', '*', '*'])

    expect(Object.getOwnPropertyDescriptor(proxy, 'A')?.value).toBe('1')
    expect(Object.getOwnPropertyDescriptors(proxy)).toHaveProperty('A')
    expect(Object.keys(proxy)).toStrictEqual(['C', 'B'])
    expect(Reflect.get(proxy, 'A')).toBe('1')
    expect(names).toStrictEqual(['*', '*', '*', 'A', '*', 'A'])

    await nextRun()

    expect(names).toStrictEqual(['*', '*', '*', 'A', '*', 'A', LISTED_NAMES])
  })

  it('lists the names without a call of Object.keys that a test replaced', () => {
    let names: string[] = []
    let proxy = createEnvironmentProxy({ A: '1' }, createState(names))
    let listNames = vi.spyOn(Object, 'keys')

    let listed = Object.keys(proxy)
    let { calls } = listNames.mock
    listNames.mockRestore()

    expect(listed).toStrictEqual(['A'])
    expect(calls).toHaveLength(1)
  })

  it('takes a for...in copy that checks each name with Object.hasOwn as part of the listing', () => {
    let names: string[] = []
    let proxy = createEnvironmentProxy(
      { C: '3', B: '2', A: '1' },
      createState(names),
    )
    let copy: Record<string, unknown> = {}
    for (let name in proxy) {
      if (Object.hasOwn(proxy, name)) {
        copy[name] = Reflect.get(proxy, name)
      }
    }

    expect(copy).toStrictEqual({ C: '3', B: '2', A: '1' })
    expect(names).toStrictEqual(['*'])
  })

  it('reports a variable read after a listing that read no values, even the last one it listed', () => {
    let names: string[] = []
    let proxy = createEnvironmentProxy(
      { C: '3', B: '2', A: '1' },
      createState(names),
    )

    expect(Object.getOwnPropertyDescriptors(proxy)).toHaveProperty('C')
    expect(Reflect.get(proxy, 'A')).toBe('1')
    expect(Reflect.get(proxy, 'C')).toBe('3')

    let read: unknown[] = []
    for (let name in proxy) {
      if (name === 'B') {
        read.push(Reflect.get(proxy, name))
      }
    }

    expect(read).toStrictEqual(['2'])
    expect(names).toStrictEqual(['*', 'A', 'C', '*', 'B'])
  })

  it('takes the values a listing reads after all descriptors as part of it, as JSON.stringify reads them', async () => {
    let names: string[] = []
    let proxy = createEnvironmentProxy(
      { C: '3', B: '2', A: '1' },
      createState(names),
    )
    let copy: Record<string, unknown> = {}
    for (let name of Object.keys(proxy)) {
      copy[name] = Reflect.get(proxy, name)
    }

    expect(JSON.stringify(proxy)).toBe('{"C":"3","B":"2","A":"1"}')
    expect(copy).toStrictEqual({ C: '3', B: '2', A: '1' })

    await nextRun()

    expect(names).toStrictEqual(['*', '*'])
  })

  it('reports a variable read by name after a listing even when it is the first one listed', async () => {
    let names: string[] = []
    let proxy = createEnvironmentProxy(
      { C: '3', B: '2', A: '1' },
      createState(names),
    )

    expect(Object.getOwnPropertyDescriptors(proxy)).toHaveProperty('C')
    expect(Reflect.get(proxy, 'C')).toBe('3')
    expect(names).toStrictEqual(['*'])

    await nextRun()

    expect(names).toStrictEqual(['*', 'C'])

    expect(Object.getOwnPropertyDescriptors(proxy)).toHaveProperty('C')
    expect(Reflect.get(proxy, 'A')).toBe('1')
    expect(Reflect.get(proxy, 'C')).toBe('3')
    expect(Reflect.get(proxy, 'A')).toBe('1')
    expect(names).toStrictEqual(['*', 'C', '*', 'A'])

    await nextRun()

    expect(names).toStrictEqual(['*', 'C', '*', 'A', 'A', 'C'])
  })

  it('reports each read of a variable counted by name at once while the state is late, those a listing takes too', async () => {
    let names: string[] = []
    let state = createState(names)
    state.late = true
    let proxy = createEnvironmentProxy({ D: '4', C: '3' }, state)

    expect(Object.keys(proxy)).toStrictEqual(['D', 'C'])
    expect(names).toStrictEqual(['*', 'C'])

    expect(Reflect.get(proxy, 'C')).toBe('3')
    expect(names).toStrictEqual(['*', 'C', 'C'])

    await nextRun()

    expect(names).toStrictEqual(['*', 'C', 'C'])
  })

  it('takes the values JSON.stringify reads as part of the listing after a variable was read by name', async () => {
    let names: string[] = []
    let proxy = createEnvironmentProxy(
      { C: '3', B: '2', A: '1' },
      createState(names),
    )

    expect(Reflect.get(proxy, 'B')).toBe('2')
    expect(JSON.stringify(proxy)).toBe('{"C":"3","B":"2","A":"1"}')

    await nextRun()

    expect(names).toStrictEqual(['B', 'toJSON', '*'])
  })

  it('takes values read after all descriptors in any order as part of the listing, as Node reads them sorted on Windows', () => {
    let names: string[] = []
    let proxy = createEnvironmentProxy(
      { C: '3', B: '2', A: '1' },
      createState(names),
    )
    let keys = Object.keys(proxy)
    let values = keys.toSorted().map(name => Reflect.get(proxy, name) as string)

    expect(values).toStrictEqual(['1', '2', '3'])
    expect(names).toStrictEqual(['*'])
  })

  it('reports variables read by name after a listing even when they are the first ones listed, in order', async () => {
    let names: string[] = []
    let proxy = createEnvironmentProxy(
      { C: '3', B: '2', A: '1' },
      createState(names),
    )

    expect(Object.getOwnPropertyDescriptors(proxy)).toHaveProperty('C')
    expect(Reflect.get(proxy, 'C')).toBe('3')
    expect(Reflect.get(proxy, 'B')).toBe('2')
    expect(names).toStrictEqual(['*'])

    await nextRun()

    expect(names).toStrictEqual(['*', 'C', 'B'])
  })

  it('reports a descriptor asked for by name after a listing that asked for none', async () => {
    let names: string[] = []
    let proxy = createEnvironmentProxy(
      { C: '3', B: '2', A: '1' },
      createState(names),
    )

    expect(Object.getOwnPropertyNames(proxy)).toStrictEqual(['C', 'B', 'A'])
    expect(Object.getOwnPropertyDescriptor(proxy, 'B')?.value).toBe('2')
    expect(Object.getOwnPropertyDescriptor(proxy, 'C')?.value).toBe('3')
    expect(Reflect.ownKeys(proxy)).toHaveLength(3)
    expect(Object.getOwnPropertyDescriptor(proxy, 'C')?.value).toBe('3')

    await nextRun()

    expect(names).toStrictEqual(['*', 'B', 'C', '*', 'C'])
  })

  it('takes the copy rest destructuring makes as part of the listing, but the names it takes', () => {
    let names: string[] = []
    let proxy = createEnvironmentProxy(
      { C: '3', B: '2', A: '1' },
      createState(names),
    )
    let { A, B, ...rest } = proxy as Record<string, string>

    expect([A, B, rest]).toStrictEqual(['1', '2', { C: '3' }])
    expect(names).toStrictEqual(['A', 'B', '*'])
  })

  it('reports whether a name exists and its descriptor after the listing passed it', () => {
    let names: string[] = []
    let proxy = createEnvironmentProxy({ B: '2', A: '1' }, createState(names))

    expect(Object.getOwnPropertyDescriptors(proxy)).toHaveProperty('B')
    expect(Reflect.get(proxy, Symbol.iterator)).toBeUndefined()
    expect(Reflect.has(proxy, 'B')).toBe(true)
    expect(Object.hasOwn(proxy, 'B')).toBe(true)
    expect(names).toStrictEqual(['*', 'B', 'B'])
  })

  it('takes what another proxy reads for a read of the listing as part of it', () => {
    let names: string[] = []
    let state = createState(names)
    let target = { B: '2', A: '1' }
    let inner = createEnvironmentProxy(target, state)
    let outer = createEnvironmentProxy(
      new Proxy(target, {
        get: (_, name) => Reflect.get(inner, name) as unknown,
      }),
      state,
    )

    expect({ ...outer }).toStrictEqual({ B: '2', A: '1' })
    expect(names).toStrictEqual(['*'])

    expect(Reflect.get(outer, 'A')).toBe('1')
    expect(names).toStrictEqual(['*', 'A', 'A'])
  })

  it('takes every read of a variable that counts in * during a listing as part of it', () => {
    let names: string[] = []
    let state = createState(names)
    state.byName = new Set()
    let proxy = createEnvironmentProxy({ B: '2', A: '1' }, state)

    expect(Object.getOwnPropertyDescriptors(proxy)).toHaveProperty('B')
    expect(Reflect.get(proxy, 'A')).toBe('1')
    expect(Reflect.has(proxy, 'C')).toBe(false)
    expect(names).toStrictEqual(['*'])
  })

  it('reads the state at every trap, never a copy of it', async () => {
    let first: string[] = []
    let second: string[] = []
    let state = createState(first)
    let proxy = createEnvironmentProxy({}, state)
    Reflect.get(proxy, 'A')

    state.record = name => {
      second.push(name)
    }
    state.ignored = new Set(['A'])
    Reflect.get(proxy, 'A')
    Reflect.get(proxy, 'B')
    Reflect.has(proxy, 'D')
    Reflect.getOwnPropertyDescriptor(proxy, 'E')

    state.ignored = new Set()
    Reflect.get(proxy, 'A')
    Object.getOwnPropertyDescriptors(proxy)
    state.listing = null
    await nextRun()

    expect(first).toStrictEqual(['A'])
    expect(second).toStrictEqual(['B', 'D', 'E', 'A', '*'])
    expect(state.listing).toBeNull()
  })

  it('ends a listing after fake timers replace queueMicrotask', async () => {
    let names: string[] = []
    let state = createState(names)
    let proxy = createEnvironmentProxy({ B: '2', A: '1' }, state)
    vi.useFakeTimers({ toFake: ['queueMicrotask'] })
    Object.keys(proxy)
    let timers = vi.getTimerCount()
    await nextRun()
    vi.useRealTimers()

    expect(timers).toBe(0)
    expect(state.listing).toBeNull()
    expect(Reflect.get(proxy, 'A')).toBe('1')
    expect(names).toStrictEqual([LISTED_NAMES, 'A'])
  })

  it('records nothing while there is no receiver', () => {
    let state = createState([])
    state.record = null
    let proxy = createEnvironmentProxy({ A: '1' }, state)

    expect(Reflect.get(proxy, 'A')).toBe('1')
    expect(Object.keys(proxy)).toStrictEqual(['A'])
  })

  describe('with the names Object.keys lists', () => {
    it('reports the names alone when no value is read', async () => {
      let names: string[] = []
      let proxy = createEnvironmentProxy({ D: '4', C: '3' }, createState(names))

      expect(Object.keys(proxy)).toStrictEqual(['D', 'C'])

      await nextRun()

      expect(names).toStrictEqual([LISTED_NAMES])
    })

    it('reports each name read, tested or asked for its descriptor after it, as debug reads the names it picks', async () => {
      let names: string[] = []
      let proxy = createEnvironmentProxy(
        { F: '6', E: '5', D: '4', C: '3' },
        createState(names),
      )
      let picked = Object.keys(proxy)
        .filter(name => name === 'E')
        .map(name => Reflect.get(proxy, name) as string)

      expect(picked).toStrictEqual(['5'])
      expect(Reflect.get(proxy, 'MISSING')).toBeUndefined()
      expect(Reflect.has(proxy, 'F')).toBe(true)
      expect(Object.hasOwn(proxy, 'D')).toBe(true)

      await nextRun()

      expect(names).toStrictEqual([LISTED_NAMES, 'E', 'MISSING', 'F', 'D'])
    })

    it('reports the descriptor of the only variable asked for after it, and takes a read of its value for a copy', async () => {
      let names: string[] = []
      let proxy = createEnvironmentProxy({ D: '4' }, createState(names))

      expect(Object.keys(proxy)).toStrictEqual(['D'])
      expect(Object.getOwnPropertyDescriptor(proxy, 'D')?.value).toBe('4')

      await nextRun()

      expect(names).toStrictEqual([LISTED_NAMES, 'D'])

      names.length = 0

      expect(Object.keys(proxy)).toStrictEqual(['D'])
      expect(Reflect.get(proxy, 'D')).toBe('4')

      await nextRun()

      expect(names).toStrictEqual(['*'])
    })

    it('reports the reads of one listing as the next begins', () => {
      let names: string[] = []
      let proxy = createEnvironmentProxy({ E: '5', D: '4' }, createState(names))

      expect(Object.keys(proxy)).toStrictEqual(['E', 'D'])
      expect(Reflect.get(proxy, 'D')).toBe('4')
      expect({ ...proxy }).toStrictEqual({ E: '5', D: '4' })
      expect(names).toStrictEqual([LISTED_NAMES, 'D', '*'])
    })

    it('takes a run that reads every value for a listing of all variables, with values read twice and other reads between, after which one counted by name is reported too', async () => {
      let names: string[] = []
      let proxy = createEnvironmentProxy(
        { E: '5', D: '4', C: '3' },
        createState(names),
      )
      let copy: Record<string, unknown> = {}
      for (let name of Object.keys(proxy)) {
        if (name === 'C' || Reflect.get(proxy, name) !== undefined) {
          copy[name] = Reflect.get(proxy, name)
        }
        Reflect.has(proxy, 'MISSING')
      }

      expect(copy).toStrictEqual({ E: '5', D: '4', C: '3' })
      expect(names).toStrictEqual(['*'])

      Reflect.get(proxy, 'D')
      await nextRun()

      expect(names).toStrictEqual(['*', 'C'])
    })

    it('reports a variable counted by name that is read again after it, while the other read may belong to a copy', async () => {
      let names: string[] = []
      let proxy = createEnvironmentProxy({ D: '4', C: '3' }, createState(names))

      expect(Object.keys(proxy)).toStrictEqual(['D', 'C'])
      expect(Reflect.get(proxy, 'C')).toBe('3')
      expect(Reflect.get(proxy, 'C')).toBe('3')
      expect(names).toStrictEqual(['C'])

      expect(Reflect.get(proxy, 'D')).toBe('4')
      expect(names).toStrictEqual(['C', '*'])

      await nextRun()

      expect(names).toStrictEqual(['C', '*', 'C'])
    })

    it('reports no ignored name', async () => {
      let names: string[] = []
      let state = createState(names)
      state.ignored = new Set(['D'])
      let proxy = createEnvironmentProxy({ E: '5', D: '4' }, state)

      expect(Object.keys(proxy)).toStrictEqual(['E', 'D'])
      expect(Reflect.get(proxy, 'D')).toBe('4')

      await nextRun()

      expect(names).toStrictEqual([LISTED_NAMES])
    })

    it.each([
      ['a value read again', 'CI'],
      ['a variable that is not set', 'MISSING'],
    ])(
      'reports a variable counted by name that code reads after it copied all others and %s',
      async (_, between) => {
        let names: string[] = []
        let proxy = createEnvironmentProxy(
          { GITHUB_SHA: '1', CI: 'true', A: '2' },
          { ...createState(names), byName: new Set(['GITHUB_SHA']) },
        )

        for (let name of Object.keys(proxy)) {
          if (name !== 'GITHUB_SHA') {
            Reflect.get(proxy, name)
          }
        }
        Reflect.get(proxy, between)
        Reflect.get(proxy, 'GITHUB_SHA')
        await nextRun()

        expect(new Set(names)).toStrictEqual(new Set(['GITHUB_SHA', '*']))
      },
    )

    it.each<[string, string[], string[]]>([
      ['in their order', ['GITHUB_SHA', 'CI', 'A'], ['*']],
      [
        'but one counted by name, then that one',
        ['CI', 'A', 'GITHUB_SHA'],
        ['*', 'GITHUB_SHA'],
      ],
    ])(
      'reports what code reads that goes through all names %s',
      async (_, order, reported) => {
        let names: string[] = []
        let proxy = createEnvironmentProxy(
          { GITHUB_SHA: '1', CI: 'true', A: '2' },
          { ...createState(names), byName: new Set(['GITHUB_SHA']) },
        )

        expect(Object.keys(proxy)).toStrictEqual(['GITHUB_SHA', 'CI', 'A'])

        for (let name of order) {
          Reflect.get(proxy, name)
        }
        await nextRun()

        expect(names).toStrictEqual(reported)
      },
    )

    it('reports a variable counted by name of a copy that code finished only after another read', async () => {
      let names: string[] = []
      let proxy = createEnvironmentProxy(
        { GITHUB_SHA: '1', CI: 'true', A: '2' },
        { ...createState(names), byName: new Set(['GITHUB_SHA']) },
      )

      for (let name of Object.keys(proxy)) {
        if (name !== 'A') {
          Reflect.get(proxy, name)
        }
      }
      Reflect.has(proxy, 'CI')
      Reflect.get(proxy, 'A')
      await nextRun()

      expect(names).toStrictEqual(['*', 'GITHUB_SHA'])
    })

    it('takes a for...in loop with other reads between for one of its listings still', async () => {
      let names: string[] = []
      let proxy = createEnvironmentProxy(
        { GITHUB_SHA: '1', CI: 'true' },
        { ...createState(names), byName: new Set(['GITHUB_SHA']) },
      )

      for (let name in proxy) {
        if (Object.hasOwn(proxy, name)) {
          Reflect.get(proxy, name)
          Reflect.get(proxy, 'CI')
          Reflect.get(proxy, 'CI')
        }
      }
      await nextRun()

      expect(names).toStrictEqual(['*'])
    })

    it('leaves out the reads made while their names are skipped, and only those', async () => {
      let names: string[] = []
      let skipped = new Set(['D'])
      let proxy = createEnvironmentProxy(
        { F: '6', E: '5', D: '4' },
        { ...createState(names), skipped },
      )

      expect(Object.keys(proxy)).toHaveLength(3)
      expect(Reflect.get(proxy, 'D')).toBe('4')

      skipped.delete('D')
      skipped.add('E')
      await nextRun()

      expect(names).toStrictEqual([LISTED_NAMES])
      expect(Object.keys(proxy)).toHaveLength(3)
      expect(Reflect.get(proxy, 'D')).toBe('4')

      skipped.add('D')
      await nextRun()

      expect(names).toStrictEqual([LISTED_NAMES, LISTED_NAMES, 'D'])
    })

    it.each<[string, ProxyHandler<object>['getOwnPropertyDescriptor']]>([
      [
        'values',
        (target, name) =>
          Reflect.get(target, name) === '4' ?
            undefined
          : Reflect.getOwnPropertyDescriptor(target, name),
      ],
      [
        'descriptors',
        (target, name) => {
          let found = Reflect.getOwnPropertyDescriptor(target, name)
          return found?.value === '4' ? undefined : found
        },
      ],
      [
        'values alone',
        (target, name) => ({
          value: Reflect.get(target, name) as unknown,
          configurable: true,
          enumerable: true,
        }),
      ],
    ])(
      'takes them for a listing of all variables when a proxy of the code picks them by their %s',
      async (_, getOwnPropertyDescriptor) => {
        let names: string[] = []
        let proxy = createEnvironmentProxy(
          { F: '6', E: '5', D: '4' },
          createState(names),
        )
        let wrapped = new Proxy(proxy, { getOwnPropertyDescriptor })

        expect(Reflect.get(proxy, 'E')).toBe('5')
        expect(Object.keys(wrapped)).toContain('E')

        await nextRun()

        expect(names).toContain('*')
        expect(names).not.toContain(LISTED_NAMES)
      },
    )

    it('reports a variable counted by name whose descriptor a proxy of the code asks for after it read a value', async () => {
      let names: string[] = []
      let proxy = createEnvironmentProxy({ C: '3', D: '4' }, createState(names))
      let wrapped = new Proxy(proxy, {
        getOwnPropertyDescriptor: (target, name) => {
          Reflect.get(target, 'D')
          return Reflect.getOwnPropertyDescriptor(target, name)
        },
      })

      expect(Object.keys(wrapped)).toStrictEqual(['C', 'D'])

      await nextRun()

      expect(names).toStrictEqual(['*', 'C'])
    })

    it('reports the names alone through a proxy of the code without a look at descriptors', async () => {
      let names: string[] = []
      let proxy = createEnvironmentProxy({ E: '5', D: '4' }, createState(names))

      expect(Object.keys(new Proxy(proxy, {}))).toStrictEqual(['E', 'D'])

      await nextRun()

      expect(names).toStrictEqual([LISTED_NAMES])
    })

    it('reports each read at once when the state turns late after it', () => {
      let names: string[] = []
      let state = createState(names)
      let proxy = createEnvironmentProxy({ E: '5', D: '4' }, state)

      expect(Object.keys(proxy)).toStrictEqual(['E', 'D'])

      state.late = true

      expect(Reflect.get(proxy, 'D')).toBe('4')
      expect(names).toStrictEqual(['D'])
    })
  })
})
