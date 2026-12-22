import type { JSXOpeningElement } from 'oxc-parser'

import type { SourceCode } from '../../../types/source/source-code'

import { isIntrinsicTag } from '../../syntax/is-intrinsic-tag'

/**
 * Tags of the elements inside which a header, a footer or an aside is not a
 * landmark of the page.
 */
let sectioningTags = new Set(['article', 'section', 'aside', 'main', 'nav'])

/**
 * Roles of built-in elements inside which a header, a footer or an aside is not
 * a landmark of the page either.
 */
let sectioningRoles = new Set([
  'complementary',
  'navigation',
  'article',
  'region',
  'main',
])

/**
 * White space between the tokens of a `role` attribute.
 */
const ROLE_SEPARATOR_PATTERN = /\s+/u

/**
 * Reads whether a header, a footer or an aside is at the level of the page,
 * where it is a landmark, as far as the elements around it in the same tree
 * show it: the nearest of them that is an article, an aside, `main`, a nav or a
 * section, or that has one of their roles among the tokens of its `role`, puts
 * it inside that element, and the body, when it comes first, at the level of
 * the page, unless a component or a role that the source does not show comes
 * between them. When neither encloses it, as at the root of a component, which
 * may be rendered anywhere, the source does not show it.
 *
 * @param element - Opening tag.
 * @param source - Source and parent links.
 * @returns True in the body, false inside such an element, or null when the
 *   source does not show it.
 */
export function getPageLevel(
  element: JSXOpeningElement,
  source: SourceCode,
): boolean | null {
  let shown = true
  let node = source.getParent(source.getParent(element)!)
  while (node) {
    if (node.type === 'JSXElement') {
      let { openingElement } = node
      let { name } = openingElement
      let tag = name.type === 'JSXIdentifier' ? name.name : ''
      if (tag === 'body') {
        return shown ? true : null
      }
      if (sectioningTags.has(tag)) {
        return false
      }
      let role = isIntrinsicTag(name) ? readRole(openingElement) : undefined
      if (
        role
          ?.split(ROLE_SEPARATOR_PATTERN)
          .some(token => sectioningRoles.has(token))
      ) {
        return false
      }
      if (role === undefined) {
        shown = false
      }
    }
    node = source.getParent(node)
  }
  return null
}

/**
 * Reads the role that the `role` attribute of an element gives it, as far as
 * the source shows it.
 *
 * @param element - Opening tag of a built-in element.
 * @returns The value of the attribute in lowercase, an empty string without a
 *   `role` attribute, or undefined when a braced value that is not a string or
 *   a spread that may set the attribute decides it.
 */
function readRole(element: JSXOpeningElement): undefined | string {
  let attribute = element.attributes.findLast(
    item =>
      item.type === 'JSXSpreadAttribute' ||
      (item.name.type === 'JSXIdentifier' && item.name.name === 'role'),
  )
  if (!attribute) {
    return ''
  }
  if (attribute.type === 'JSXSpreadAttribute') {
    return undefined
  }
  let { value } = attribute
  let literal =
    value?.type === 'JSXExpressionContainer' ? value.expression : value
  if (literal?.type !== 'Literal' || typeof literal.value !== 'string') {
    return undefined
  }
  return literal.value.toLowerCase()
}
