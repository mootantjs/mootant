/**
 * Node type that reads with `an` before it, such as `Identifier` or
 * `UpdateExpression`; `UnaryExpression` reads with `a`.
 */
// spell-checker: disable-next-line
const VOWEL_TYPE_PATTERN = /^(?:[AEIO]|Up)/u

/**
 * Names a node type with the article that reads before it: `an` before a vowel
 * sound, as in `an Identifier` or `an UpdateExpression`, and `a` otherwise, as
 * in `a MemberExpression` or `a UnaryExpression`.
 *
 * @param type - Type of a node, such as `ArrayPattern`.
 * @returns The type after its article, such as `an ArrayPattern`.
 */
export function nameNodeType(type: string): string {
  return `${VOWEL_TYPE_PATTERN.test(type) ? 'an' : 'a'} ${type}`
}
