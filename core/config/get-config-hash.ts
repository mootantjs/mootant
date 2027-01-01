import { randomUUID } from 'node:crypto'
import { types } from 'node:util'

import type { PreparedMutators } from './prepare-mutators'

import { listPlainMembers } from '../cache/list-plain-members'
import { compareCodeUnits } from '../compare-code-units'
import { createDigest } from '../cache/create-digest'

/**
 * Object besides plain ones and arrays whose whole content can be read.
 */
type BuiltInObject =
  ReadonlyMap<unknown, unknown> | ReadonlySet<unknown> | RegExp | Date

/**
 * Prototypes of the built-in objects; an object of a class that extends one may
 * hold more.
 */
const BUILT_IN_PROTOTYPES: ReadonlySet<unknown> = new Set([
  RegExp.prototype,
  Date.prototype,
  Map.prototype,
  Set.prototype,
])

/**
 * Hashes what the configuration of a run says about which mutants are
 * generated: the mutators that are on, each with its final options and, for a
 * mutator of a plugin, the version of the plugin; and the settings, where
 * neither the order of the `loggers` nor a repeated one counts. The mutators
 * come in rank order, which no configuration changes. Names of presets and
 * plugins without a mutator that is on are left out, as they change no mutant.
 *
 * @param prepared - Mutators of the run.
 * @param prepared.mutators - Active mutators in rank order.
 * @param prepared.settings - Merged settings.
 * @param prepared.plugins - Versions of the plugins by namespace.
 * @returns SHA-256 in hex; another one on every call when an option holds
 *   something that cannot be compared (`describeValue`).
 */
export function getConfigHash({
  mutators,
  settings,
  plugins,
}: Pick<PreparedMutators, 'mutators' | 'settings' | 'plugins'>): string {
  let described = new Map<unknown, unknown>()
  return createDigest([
    mutators.map(({ options, id }) => [
      id,
      id.includes('/') ? plugins[id.slice(0, id.indexOf('/'))] : null,
      describeValue(options, described),
    ]),
    describeValue(
      {
        ...settings,
        loggers: [...new Set(settings.loggers)].toSorted(compareCodeUnits),
      },
      described,
    ),
  ])
}

/**
 * Lists the kind of an object and what it holds. The order of the keys of a
 * plain object does not count, but that of a `Map` or a `Set` does, as a
 * mutator that goes through one may depend on it, and so does the `lastIndex`
 * of a `RegExp`, where its next search may start.
 *
 * @param value - Object to look into.
 * @param describe - Describes a value that the object holds.
 * @returns The kind, then the descriptions of the content, or null when the
 *   content cannot be read.
 */
function describeContent(
  value: unknown,
  describe: (member: unknown) => unknown,
): unknown[] | null {
  let members = listPlainMembers(value)?.map(member => describe(member))
  if (members !== undefined) {
    return Array.isArray(value) ?
        ['array', ...members]
      : [
          'object',
          ...Object.keys(value as object)
            .map((name, index): [string, unknown] => [name, members[index]])
            .toSorted(([left], [right]) => compareCodeUnits(left, right)),
        ]
  }
  if (!isBuiltInObject(value)) {
    return null
  }
  if (types.isRegExp(value)) {
    return ['regexp', value.source, value.flags, describe(value.lastIndex)]
  }
  if (types.isDate(value)) {
    return ['date', value.getTime()]
  }
  return [
    types.isMap(value) ? 'map' : 'set',
    ...Array.from<unknown, unknown>(value, member => describe(member)),
  ]
}

/**
 * Describes a value as plain JSON, so that equal values get equal texts and
 * others do not. The options of a plugin mutator may hold anything, while
 * `JSON.stringify` writes every `RegExp`, `Map` and `Set` as `{}`, leaves out
 * functions and throws on big integers. An object is described once, by a hash
 * of what it holds, so one that many others share costs no more than one that
 * is held once, and sharing changes no description. What cannot be compared
 * gets a description that no other value has, nor the same one in another run:
 * a function, whose text does not tell the variables it uses, a symbol, a
 * proxy, an object of a class or with getters, an array with holes, and an
 * object that holds itself.
 *
 * @param value - Value to describe.
 * @param described - Descriptions of the objects met so far, added to; an
 *   object whose content is still being described is there as one that cannot
 *   be compared.
 * @returns A string, a boolean and null as they are, else an array that starts
 *   with the kind of the description.
 */
function describeValue(
  value: unknown,
  described: Map<unknown, unknown>,
): unknown {
  if (
    value === null ||
    typeof value === 'string' ||
    typeof value === 'boolean'
  ) {
    return value
  }
  if (
    value === undefined ||
    typeof value === 'number' ||
    typeof value === 'bigint'
  ) {
    return [typeof value, Object.is(value, -0) ? '-0' : String(value)]
  }
  if (!described.has(value)) {
    described.set(value, ['unknown', randomUUID()])
    let content = describeContent(value, member =>
      describeValue(member, described),
    )
    if (content !== null) {
      described.set(value, ['content', createDigest(content)])
    }
  }
  return described.get(value)
}

/**
 * Tells whether a value is a `RegExp`, a `Date`, a `Map` or a `Set` that holds
 * nothing beyond what every such object does, for a `RegExp` its `lastIndex`,
 * without running any code of it.
 *
 * @param value - Value to check.
 * @returns Whether it is.
 */
function isBuiltInObject(value: unknown): value is BuiltInObject {
  return (
    (types.isRegExp(value) ||
      types.isDate(value) ||
      types.isMap(value) ||
      types.isSet(value)) &&
    BUILT_IN_PROTOTYPES.has(Object.getPrototypeOf(value)) &&
    Reflect.ownKeys(value).length === (types.isRegExp(value) ? 1 : 0)
  )
}
