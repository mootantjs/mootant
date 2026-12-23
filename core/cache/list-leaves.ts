import { listPlainMembers } from './list-plain-members'

/**
 * Takes a value apart: lists what its plain objects and plain arrays
 * (`listPlainMembers`) hold in the end, at every depth, without running any
 * code of it.
 *
 * @param value - Value to take apart.
 * @param holders - Objects and arrays the value is in; none when omitted.
 * @returns Everything in the value that is no plain object or array, in order:
 *   the value alone when it is none itself. An object that holds itself is in
 *   the list where it comes again.
 */
export function listLeaves(
  value: unknown,
  holders: readonly unknown[] = [],
): unknown[] {
  let members = holders.includes(value) ? null : listPlainMembers(value)
  let inside = [...holders, value]
  return members?.flatMap(member => listLeaves(member, inside)) ?? [value]
}
