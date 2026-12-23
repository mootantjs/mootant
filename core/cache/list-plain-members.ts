import { types } from 'node:util'

/**
 * Lists the values that a plain object or a plain array holds, without running
 * any code of it.
 *
 * @param value - Value to look into.
 * @returns The values in order, or null for anything else: a value that is no
 *   object, a proxy, an object of a class, such as a `Map`, a `Date` or one
 *   that extends `Array`, an array with a hole or a named member, and an object
 *   with a member that a getter gives or that a loop over the members does not
 *   show.
 */
export function listPlainMembers(value: unknown): unknown[] | null {
  if (typeof value !== 'object' || value === null || types.isProxy(value)) {
    return null
  }
  let prototype: unknown = Object.getPrototypeOf(value)
  let names = Object.keys(value)
  let hidden = Reflect.ownKeys(value).length - names.length
  let plain =
    Array.isArray(value) ?
      prototype === Array.prototype &&
      hidden === 1 &&
      names.length === value.length &&
      names.every((name, index) => name === String(index))
    : (prototype === null || prototype === Object.prototype) && hidden === 0
  let members = names.map(name => Object.getOwnPropertyDescriptor(value, name)!)
  return plain && members.every(member => 'value' in member) ?
      members.map(member => member.value as unknown)
    : null
}
