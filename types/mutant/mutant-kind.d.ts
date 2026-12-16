/**
 * How the mutant switch hosts a mutant, and so how a mutant is applied to the
 * file:
 *
 * - `expression`: a conditional expression around the replaced expression; the
 *   replacement is written inside parentheses, and in place of a quoted JSX
 *   attribute value inside braces around them, as in `type={("")}`. The removal
 *   of an argument is of this kind, as is a removal that replaces a whole
 *   literal: the replacement is the call, its optional chain or the literal
 *   without the removed node.
 * - `block`: an `if`/`else` around the replaced statement; the replacement is
 *   written inside braces.
 * - `element`: the removal of an element of an array literal, hosted with the
 *   other removals of the literal: the switched file runs the literal as
 *   written unless one of them is active, and then a copy of it that leaves
 *   that element out. The replacement is written as is: an empty text, which
 *   deletes the element with its comma, or, in TypeScript, where the deletion
 *   would join the elements around it into type arguments, the elements before
 *   it from the first one it puts in parentheses, as `(a < b), ` in place of `a
 *   < b, x + 1, ` (see `groupJoinedElements`).
 * - `property`: the removal of a member of an object literal, hosted and written
 *   like `element`.
 */
export type MutantKind = 'expression' | 'property' | 'element' | 'block'
