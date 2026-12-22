import type { JSXOpeningElement, JSXAttribute } from 'oxc-parser'

import type { SourceCode } from '../../../types/source/source-code'

import { isIntrinsicTag } from '../../syntax/is-intrinsic-tag'
import { isSvgDescendant } from './is-svg-descendant'
import { isTextAria } from './is-text-aria'

/**
 * What an attribute does to its element, which decides how string-literal and
 * jsx-element change it: `text` links elements or names one, `destination` sets
 * where a link or a form goes, `state` describes the element, `flag` turns a
 * boolean property on, `role` overrides the role and `type` sets the type of an
 * input or a button.
 */
export type SemanticKind =
  'destination' | 'state' | 'flag' | 'role' | 'text' | 'type'

/**
 * ARIA attributes of the table that describe the state of an element with a
 * token, such as `true` or `page`: `aria-busy`, `aria-checked`, `aria-current`,
 * `aria-disabled`, `aria-expanded`, `aria-hidden`, `aria-invalid`,
 * `aria-pressed` and `aria-selected`. Other ARIA attributes with a token, such
 * as `aria-live` or `aria-sort`, are not in the table.
 */
let stateAria = new Set([
  'aria-disabled',
  'aria-expanded',
  'aria-selected',
  'aria-checked',
  'aria-current',
  'aria-invalid',
  'aria-pressed',
  'aria-hidden',
  'aria-busy',
])

/**
 * Attributes that take a boolean even without an explicit value.
 */
let flags = new Set([
  'disabled',
  'required',
  'readOnly',
  'readonly',
  'multiple',
  'hidden',
  'open',
])

/**
 * Text attributes that only some elements use, with the tags of those elements;
 * `id` applies to every element.
 */
let textTags = new Map([
  [
    'name',
    ['button', 'fieldset', 'form', 'input', 'output', 'select', 'textarea'],
  ],
  ['defaultValue', ['input', 'select', 'textarea']],
  ['placeholder', ['input', 'textarea']],
  ['alt', ['area', 'img', 'input']],
  ['htmlFor', ['label', 'output']],
  ['for', ['label', 'output']],
])

/**
 * Tags of the elements that decorative icons usually are, whose `aria-hidden`
 * only hides an icon.
 */
let iconTags = new Set(['svg', 'img', 'i'])

/**
 * Reads what a JSX attribute does to its element, from its name, its element
 * and the elements around it: the one table that string-literal consults for
 * quoted values and for strings in braces, and jsx-element for braced values,
 * flags and roles. On a component only `to` and `href` count, as the
 * destinations of router links. On a built-in element the table holds the ARIA
 * attributes with a text or ids (see `isTextAria`) and `id` on any element,
 * `alt`, `placeholder`, `name`, `defaultValue` and `htmlFor` or `for` on the
 * elements that use them (`text`); `href` of a link and `action` of a form
 * (`destination`); the nine ARIA states `aria-busy`, `aria-checked`,
 * `aria-current`, `aria-disabled`, `aria-expanded`, `aria-hidden`,
 * `aria-invalid`, `aria-pressed` and `aria-selected`, `aria-hidden` apart on an
 * `svg`, an `img` or an `i`, which mostly hide decorative icons, and
 * `defaultChecked` (`state`); the boolean attributes (`flag`); `role` (`role`),
 * whose string value may still leave the element with its implicit role (see
 * `isImplicitRole`); and `type` of an input or a button (`type`). Other ARIA
 * attributes with a token, such as `aria-live` or `aria-sort`, are not in the
 * table. Neither are the attributes of an element inside an `<svg>` element
 * (see `isSvgDescendant`), which draw rather than describe, namespaced names
 * and namespaced tags.
 *
 * @param attribute - Attribute of the element.
 * @param element - Opening tag that holds the attribute.
 * @param source - Source and parent links.
 * @returns The kind, or null when the attribute is not in the table.
 */
export function getSemanticKind(
  attribute: JSXAttribute,
  element: JSXOpeningElement,
  source: SourceCode,
): SemanticKind | null {
  let { name } = attribute
  if (name.type !== 'JSXIdentifier') {
    return null
  }
  if (!isIntrinsicTag(element.name)) {
    return name.name === 'to' || name.name === 'href' ? 'destination' : null
  }
  if (element.name.type !== 'JSXIdentifier') {
    return null
  }
  let kind = readKind(name.name, element.name.name)
  return kind === null || isSvgDescendant(element, source) ? null : kind
}

/**
 * Looks an attribute of a built-in element up in the table by its name and the
 * tag of the element.
 *
 * @param name - Name of the attribute.
 * @param tag - Tag of the element.
 * @returns The kind, or null when the table does not have the attribute.
 */
function readKind(name: string, tag: string): SemanticKind | null {
  if (isTextAria(name)) {
    return 'text'
  }
  if (stateAria.has(name)) {
    return name === 'aria-hidden' && iconTags.has(tag) ? null : 'state'
  }
  if (flags.has(name)) {
    return 'flag'
  }
  switch (name) {
    case 'defaultChecked':
      return 'state'
    case 'action':
      return tag === 'form' ? 'destination' : null
    case 'href':
      return tag === 'a' || tag === 'area' ? 'destination' : null
    case 'type':
      return tag === 'input' || tag === 'button' ? 'type' : null
    case 'role':
      return 'role'
    case 'id':
      return 'text'
    default:
      return textTags.get(name)?.includes(tag) ? 'text' : null
  }
}
