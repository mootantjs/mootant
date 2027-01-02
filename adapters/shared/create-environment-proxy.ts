import type { EnvironmentProxyState } from './types/environment-proxy-state'
import type { EnvironmentListing } from './types/environment-listing'

import { isCalledByObjectKeys } from './is-called-by-object-keys'
import { ENVIRONMENT_SLOT } from './environment-slot'
import { LISTED_NAMES } from './listed-names'

/**
 * What a trap reads of a name: its descriptor, whether it exists, or its value.
 */
type ReadKind = 'descriptor' | 'presence' | 'value'

/**
 * `Object.keys` as this module loads, since a test may replace it or count its
 * calls.
 */
let listNames = Object.keys

/**
 * Wraps an object of environment variables, or of other values code reads by
 * name, in a proxy that reports to the receiver of the state the names read and
 * `*` when they are listed. When `Object.keys` lists them, which reads no value
 * (`isCalledByObjectKeys`), it reports `LISTED_NAMES` and each name read in the
 * same synchronous run instead, unless the run reads every value, which is `*`
 * again, or another read comes before `Object.keys` asked for every descriptor,
 * as a proxy of the code between the two makes, which may pick names by value.
 * Reads in the same synchronous run after a listing reported as `*` are part of
 * it and are not reported, but for the variables the state names as counted by
 * name only (`byName`): a read of one is reported unless it is a read of a
 * listing that goes through every enumerable name it returned, in order, as
 * spreading, `JSON.stringify` and `for...in` do. Such a listing asks for the
 * descriptor of each name but those rest destructuring took right before, and
 * reads each value either right after its descriptor, with a second look at the
 * descriptor allowed, or after all descriptors, one right after another; reads
 * another proxy makes for its reads are part of it. During any listing the
 * descriptor of a name that is not enumerable is never reported, since a copy
 * asks for it too. The reads of a listing that stops short are reported at the
 * end of the synchronous run, and a question whether a name exists is never
 * part of a listing. While the state is `late`, as after the end record of a
 * test process, which may end before a listing does, `Object.keys` is reported
 * as `*` too, and each read of a variable counted by name only is reported at
 * once, a read of a listing too. The fields of the state are read at every
 * trap, since their owner replaces them later.
 *
 * @param target - Object to wrap.
 * @param state - Tracking state; `listing` is written here too.
 * @returns Object that reads and writes through to the target and reports what
 *   code reads; a write made through an object that inherits from it goes to
 *   that object, as on the target. It answers that it has `ENVIRONMENT_SLOT`,
 *   so a caller can tell it from a plain object.
 */
export function createEnvironmentProxy(
  target: object,
  state: EnvironmentProxyState,
): object {
  /**
   * A test's fake timers replace the global after this.
   */
  let schedule = queueMicrotask
  /**
   * Names read by value through this proxy since its last other read, which
   * rest destructuring of it takes before it lists it.
   */
  let taken = new Set<string>()
  /**
   * Reports the reads of a listing that did not go through every name.
   *
   * @param listing - Listing to end.
   */
  function flush(listing: EnvironmentListing): void {
    for (let name of listing.deferred) {
      state.record?.(name)
    }
    listing.deferred.clear()
  }
  /**
   * Turns a listing of names alone into one of all variables.
   *
   * @param listing - Listing under way.
   */
  function widen(listing: EnvironmentListing): void {
    listing.whole = true
    listing.deferred.delete('*')
    state.record?.('*')
  }
  /**
   * Reports the read of a name, unless the `*` of the listing under way stands
   * for it. What the listing may still turn into a part of `*`, when it goes
   * through every name, waits for that, unless the state is `late`: its own
   * reads of the names counted by name only, and, while it listed names alone,
   * each read of any other. A name in another letter case counts as the same
   * one, as it reads the same variable on Windows.
   *
   * @param name - Name read.
   * @param listed - Whether the read may be one of the listing.
   */
  function report(name: string, listed: boolean): void {
    let { listing } = state
    let exact =
      listing !== null &&
      [name, name.toUpperCase(), name.toLowerCase()].some(key =>
        state.byName.has(key),
      )
    if (listing === null || (exact && !listed)) {
      state.record?.(name)
    } else if (exact || !listing.whole) {
      if (state.late) {
        state.record?.(name)
      } else {
        listing.deferred.add(name)
      }
    }
  }
  /**
   * Makes a read of a name and reports it (`report`); while a read of a listing
   * is made, another proxy reading the same name for it counts as part of it
   * too.
   *
   * @param name - Property key read.
   * @param kind - What the read asks of the name.
   * @param read - Makes the read.
   * @returns What the read gives.
   */
  function track<T>(name: string | symbol, kind: ReadKind, read: () => T): T {
    let { listing } = state
    if (
      typeof name !== 'string' ||
      listing?.nested === name ||
      (kind === 'descriptor' && listing?.hidden.has(name))
    ) {
      return read()
    }
    if (
      kind === 'value' &&
      listing?.whole === false &&
      (listing.last === null || name !== listing.names[listing.copied])
    ) {
      listing.interrupted = true
    }
    let listed = listing !== null && isListed(listing, name, kind)
    if (!listed && kind === 'value') {
      taken.add(name)
    } else {
      taken.clear()
    }
    if (!listed && listing?.whole === false && !isDescribed(listing)) {
      widen(listing)
    }
    if (!state.ignored.has(name) && state.skipped?.has(name) !== true) {
      report(name, listed)
    }
    if (listing === null || !listed) {
      return read()
    }
    if (isComplete(listing)) {
      let { interrupted, deferred } = listing
      if (!listing.whole && listing.copied > 0) {
        widen(listing)
      }
      listing.deferred = new Set(
        listing.whole ?
          [...deferred].filter(kept => interrupted && state.byName.has(kept))
        : [LISTED_NAMES],
      )
    }
    let { nested } = listing
    listing.nested = name
    try {
      return read()
    } finally {
      listing.nested = nested
    }
  }
  let proxy: object = new Proxy(target, {
    ownKeys: object => {
      if (state.listing === null) {
        schedule(() => {
          if (state.listing !== null) {
            flush(state.listing)
          }
          state.listing = null
        })
      } else {
        flush(state.listing)
      }
      let whole = state.late === true || !isCalledByObjectKeys()
      if (whole) {
        state.record?.('*')
      }
      let keys = Reflect.ownKeys(object)
      let names = listNames(object)
      let enumerable = new Set<string | symbol>(names)
      state.listing = {
        hidden: new Set(keys.filter(key => !enumerable.has(key))),
        deferred: new Set(whole ? [] : ['*']),
        taken: whole ? taken : new Set(),
        interrupted: false,
        described: 0,
        unread: null,
        nested: null,
        last: null,
        copied: 0,
        next: 0,
        whole,
        names,
      }
      taken = new Set()
      return keys
    },
    has: (object, name) =>
      track(
        name,
        'presence',
        () => name === ENVIRONMENT_SLOT || Reflect.has(object, name),
      ),
    getOwnPropertyDescriptor: (object, name) =>
      track(name, 'descriptor', () =>
        Reflect.getOwnPropertyDescriptor(object, name),
      ),
    // eslint-disable-next-line typescript/max-params -- A proxy's set trap takes four parameters.
    set: (object, name, value, receiver) =>
      Reflect.set(object, name, value, receiver === proxy ? object : receiver),
    get: (object, name) =>
      track(name, 'value', () => Reflect.get(object, name) as unknown),
  })
  return proxy
}

/**
 * Tells whether a read may be a read of a listing, and moves the listing on: a
 * descriptor of the next name, passing names rest destructuring took, while the
 * listing read no value yet or the value of every name it asked the descriptor
 * of; a second look at the descriptor the listing just asked for, as a guarded
 * `for...in` takes; a value right after the descriptor of the same name, while
 * the listing read the value of every earlier one; or, after the descriptors of
 * all names, the value of a name it has yet to read, right after such a value.
 * After names alone, whose descriptors `Object.keys` asked for all at once,
 * only the last holds, after any read, so that a copy in another order or with
 * other reads in between (`interrupted`) still counts as one.
 *
 * @param listing - Listing under way.
 * @param name - Name read.
 * @param kind - What the read asks of the name.
 * @returns Whether the read may be a read of the listing.
 */
function isListed(
  listing: EnvironmentListing,
  name: string,
  kind: ReadKind,
): boolean {
  let { names, last } = listing
  if (
    kind !== 'presence' &&
    listing.whole &&
    last?.name === name &&
    !last.value &&
    listing.copied === listing.described - 1
  ) {
    if (kind === 'value') {
      listing.copied += 1
      listing.last = { value: true, name }
    }
    return true
  }
  listing.last = null
  if (kind === 'descriptor') {
    let index = listing.next
    while (
      index < names.length &&
      names[index] !== name &&
      listing.taken.has(names[index]!)
    ) {
      index += 1
    }
    if (
      names[index] !== name ||
      listing.unread !== null ||
      (listing.copied !== 0 && listing.copied !== listing.described)
    ) {
      return false
    }
    listing.next = index + 1
    listing.described += 1
    listing.last = { value: false, name }
    return true
  }
  if (kind !== 'value' || (last === null && listing.whole)) {
    return false
  }
  if (
    listing.unread === null &&
    last?.value !== true &&
    listing.copied === 0 &&
    listing.described === names.length
  ) {
    listing.unread = new Set(names)
  }
  if (listing.unread?.delete(name) !== true) {
    return false
  }
  listing.copied += 1
  listing.last = { value: true, name }
  return true
}

/**
 * Tells whether a listing asked for the descriptor of every name it returned
 * but those rest destructuring took.
 *
 * @param listing - Listing under way.
 * @returns Whether the descriptors are all read.
 */
function isDescribed(listing: EnvironmentListing): boolean {
  let { names, next } = listing
  while (next < names.length && listing.taken.has(names[next]!)) {
    next += 1
  }
  return next === names.length
}

/**
 * Tells whether a listing went through every name it returned: it asked for the
 * descriptor of each but those rest destructuring took, and read either no
 * value or the value of each.
 *
 * @param listing - Listing under way.
 * @returns Whether the listing is complete.
 */
function isComplete(listing: EnvironmentListing): boolean {
  return (
    isDescribed(listing) &&
    (listing.copied === 0 || listing.copied === listing.described)
  )
}
