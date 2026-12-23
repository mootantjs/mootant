import { listLeaves } from './list-leaves'

/**
 * Tells whether a value is made only of strings, booleans, finite numbers and
 * plain objects and arrays of these (`listLeaves`), so its JSON text tells it
 * from any other such value, without running any code of it. Undefined and
 * null, which is how an adapter says that it cannot tell something, make the
 * answer no wherever they are, and so do -0, whose text is that of 0, and a
 * value that holds itself.
 *
 * @param value - Value to check.
 * @returns Whether it is.
 */
export function isPlainData(value: unknown): boolean {
  return listLeaves(value).every(
    leaf =>
      typeof leaf === 'string' ||
      typeof leaf === 'boolean' ||
      (Number.isFinite(leaf) && !Object.is(leaf, -0)),
  )
}
