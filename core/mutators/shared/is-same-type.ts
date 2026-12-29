import type { TSTypeAnnotation } from 'oxc-parser'

/**
 * Tells whether two type annotations are written the same way, apart from white
 * space, comments and the separators between the members of an object type. The
 * trees are compared rather than the texts, since white space may matter: `'not
 * found'` and `'notfound'` are two types, and so are `typeof A` and `typeofA`.
 *
 * @param first - Type annotation.
 * @param second - Another type annotation.
 * @returns Whether both have the same tree.
 */
export function isSameType(
  first: TSTypeAnnotation,
  second: TSTypeAnnotation,
): boolean {
  return printType(first) === printType(second)
}

/**
 * Prints the tree of a type without the positions of its nodes.
 *
 * @param type - Type annotation.
 * @returns Text that only the same type gives.
 */
function printType(type: TSTypeAnnotation): string {
  return JSON.stringify(type, (key, value: unknown) => {
    if (key === 'start' || key === 'end') {
      return undefined
    }
    return typeof value === 'bigint' ? String(value) : value
  })
}
