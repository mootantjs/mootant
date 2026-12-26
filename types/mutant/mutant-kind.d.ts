/**
 * How the mutant switch hosts a mutant, and so how a mutant is applied to the
 * file:
 *
 * - `expression`: a conditional expression around the replaced expression, or
 *   around more of the code where the replacement needs it (see `MutantHost`);
 *   the replacement is written inside parentheses, and inside braces around
 *   them in place of a quoted JSX attribute value, as in `type={("")}`, or of
 *   an element or fragment among JSX children. A change of a JSX attribute, tag
 *   or child that Mootant places on the element or fragment around it (see
 *   `getJsxHost`) is of this kind, so it is in braces when that element is
 *   among children. The removal of an argument is of this kind, as is a removal
 *   that replaces a whole literal: the replacement is the call, its optional
 *   chain or the literal without the removed node.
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
