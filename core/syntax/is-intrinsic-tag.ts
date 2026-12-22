import type { JSXElementName } from 'oxc-parser'

/**
 * Simple tag of a built-in element: one that starts with a lowercase ASCII
 * letter or contains a hyphen.
 */
const INTRINSIC_PATTERN = /^[a-z]|-/u

/**
 * Tells whether a JSX tag names a built-in element, such as `div` or
 * `my-element`, rather than a component, as TypeScript and Babel read it. A
 * namespaced tag, such as `svg:rect`, is built-in too. A member tag, such as
 * `ui.Panel`, names a component even when it starts with a lowercase letter.
 * Solid's compiler differs on a capitalized tag with a hyphen, which it reads
 * as a component.
 *
 * @param name - Name of an opening or closing tag.
 * @returns Whether the tag names a built-in element.
 */
export function isIntrinsicTag(name: JSXElementName): boolean {
  return (
    name.type === 'JSXNamespacedName' ||
    (name.type === 'JSXIdentifier' && INTRINSIC_PATTERN.test(name.name))
  )
}
