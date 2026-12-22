import type { JSXOpeningElement, JSXAttribute } from 'oxc-parser'

import type { SourceCode } from '../../../types/source/source-code'

import { getInputType } from './get-input-type'
import { getPageLevel } from './get-page-level'

/**
 * Value of an attribute that the source shows: true for an attribute without a
 * value, or the value of a quoted value or of a braced literal.
 */
type StaticValue = boolean | string | number

/**
 * Roles that HTML-AAM gives these elements whatever their attributes and place.
 */
let tagRoles = new Map([
  ['progress', 'progressbar'],
  ['datalist', 'listbox'],
  ['textarea', 'textbox'],
  ['article', 'article'],
  ['fieldset', 'group'],
  ['nav', 'navigation'],
  ['optgroup', 'group'],
  ['tbody', 'rowgroup'],
  ['tfoot', 'rowgroup'],
  ['thead', 'rowgroup'],
  ['button', 'button'],
  ['dd', 'definition'],
  ['details', 'group'],
  ['dialog', 'dialog'],
  ['figure', 'figure'],
  ['option', 'option'],
  ['output', 'status'],
  ['search', 'search'],
  ['hr', 'separator'],
  ['li', 'listitem'],
  ['meter', 'meter'],
  ['p', 'paragraph'],
  ['table', 'table'],
  ['h1', 'heading'],
  ['h2', 'heading'],
  ['h3', 'heading'],
  ['h4', 'heading'],
  ['h5', 'heading'],
  ['h6', 'heading'],
  ['main', 'main'],
  ['menu', 'list'],
  ['dt', 'term'],
  ['ol', 'list'],
  ['td', 'cell'],
  ['ul', 'list'],
  ['tr', 'row'],
])

/**
 * Roles of input elements by the state of their `type` attribute. A text or
 * search field with a `list` attribute is a combobox instead.
 */
let inputRoles = new Map([
  ['checkbox', 'checkbox'],
  ['number', 'spinbutton'],
  ['search', 'searchbox'],
  ['button', 'button'],
  ['email', 'textbox'],
  ['submit', 'button'],
  ['image', 'button'],
  ['range', 'slider'],
  ['reset', 'button'],
  ['text', 'textbox'],
  ['radio', 'radio'],
  ['tel', 'textbox'],
  ['url', 'textbox'],
])

/**
 * Roles of header cells by their `scope` attribute.
 */
let scopeRoles = new Map([
  ['colgroup', 'columnheader'],
  ['rowgroup', 'rowheader'],
  ['col', 'columnheader'],
  ['row', 'rowheader'],
])

/**
 * Reads the role that an element has without a `role` attribute, by the rules
 * of HTML-AAM, as far as its tag, its attributes and the elements around it in
 * the source show it. A link needs an `href` that the source shows as a string,
 * quoted or in braces. A header, a footer and an aside are landmarks only
 * outside an article, an aside, `main`, a nav and a section of the same tree
 * (see `getPageLevel`), so one at the root of a component counts as a landmark
 * wherever the component is rendered. A form and a section are landmarks only
 * with an `aria-label` or `aria-labelledby` text. An image with an empty `alt`
 * is presentational, and an input, a select and a header cell take their role
 * from `type` and `list`, from `multiple` and `size`, and from `scope`; a text
 * field is a combobox only with a `list` that the source shows as a string.
 * Null stands for a generic element and for a role that the source does not
 * show, such as one that depends on a braced value or on a spread that may set
 * the attribute.
 *
 * @param element - Opening tag of a built-in element.
 * @param source - Source and parent links.
 * @returns The implicit role in lowercase, such as `banner`, or null.
 */
export function getImplicitRole(
  element: JSXOpeningElement,
  source: SourceCode,
): string | null {
  if (element.name.type !== 'JSXIdentifier') {
    return null
  }
  let tag = element.name.name
  let role = tagRoles.get(tag)
  if (role !== undefined) {
    return role
  }
  switch (tag) {
    case 'section':
      return isNamed(element) ? 'region' : null
    case 'footer':
      return getPageLevel(element, source) === false ? null : 'contentinfo'
    case 'header':
      return getPageLevel(element, source) === false ? null : 'banner'
    case 'select':
      return getSelectRole(element)
    case 'aside':
      return getPageLevel(element, source) === false ? null : 'complementary'
    case 'input':
      return getInputRole(element)
    case 'form':
      return isNamed(element) ? 'form' : null
    case 'area':
    case 'a':
      return isString(findAttribute(element, 'href')) ? 'link' : null
    case 'img':
      return getImageRole(element)
    case 'th':
      return getHeaderCellRole(element)
    default:
      return null
  }
}

/**
 * Reads the role of an input by the state of its `type` attribute; a text or
 * search field with a `list` attribute is a combobox.
 *
 * @param element - Opening tag of an `input` element.
 * @returns The role, or null for a state without a role, such as `password`,
 *   and for a type or a list that the source does not show as a string.
 */
function getInputRole(element: JSXOpeningElement): string | null {
  let type = findAttribute(element, 'type')
  let value = type === null ? 'text' : type && readValue(type)
  if (typeof value !== 'string') {
    return null
  }
  let role = inputRoles.get(getInputType(value)) ?? null
  if (role === 'textbox' || role === 'searchbox') {
    let list = findAttribute(element, 'list')
    if (list !== null) {
      return isString(list) ? 'combobox' : null
    }
  }
  return role
}

/**
 * Reads the role of a select: a list box when it takes several options or shows
 * more than one row, otherwise a combobox.
 *
 * @param element - Opening tag of a `select` element.
 * @returns `listbox`, `combobox`, or null when the source does not show
 *   `multiple` or `size`.
 */
function getSelectRole(element: JSXOpeningElement): string | null {
  let multiple = findAttribute(element, 'multiple')
  let size = findAttribute(element, 'size')
  if (multiple === undefined || size === undefined) {
    return null
  }
  let many = multiple ? readValue(multiple) : false
  let rows = size ? Number(readValue(size)) : 1
  if (many === undefined || Number.isNaN(rows)) {
    return null
  }
  return many !== false || rows > 1 ? 'listbox' : 'combobox'
}

/**
 * Reads the value of an attribute that the source shows.
 *
 * @param attribute - Attribute of an element.
 * @returns True for an attribute without a value, the value of a quoted value
 *   or of a braced string, number or boolean literal, or undefined for any
 *   other value.
 */
function readValue(attribute: JSXAttribute): StaticValue | undefined {
  let { value } = attribute
  if (!value) {
    return true
  }
  let literal =
    value.type === 'JSXExpressionContainer' ? value.expression : value
  if (
    literal.type === 'Literal' &&
    ['boolean', 'string', 'number'].includes(typeof literal.value)
  ) {
    return literal.value as StaticValue
  }
  return undefined
}

/**
 * Finds the attribute that decides a name of an element: the last attribute
 * with that name, unless a spread follows it and may set the name again.
 *
 * @param element - Opening tag.
 * @param name - Attribute to find, such as `href`.
 * @returns The attribute, null when nothing sets the name, or undefined when a
 *   spread may set it.
 */
function findAttribute(
  element: JSXOpeningElement,
  name: string,
): JSXAttribute | undefined | null {
  let item = element.attributes.findLast(
    attribute =>
      attribute.type === 'JSXSpreadAttribute' ||
      (attribute.name.type === 'JSXIdentifier' && attribute.name.name === name),
  )
  if (!item) {
    return null
  }
  return item.type === 'JSXAttribute' ? item : undefined
}

/**
 * Reads the role of a header cell by its `scope` attribute; a cell without one
 * heads a column.
 *
 * @param element - Opening tag of a `th` element.
 * @returns `columnheader`, `rowheader`, or null for a scope that the source
 *   does not show or that is not a keyword.
 */
function getHeaderCellRole(element: JSXOpeningElement): string | null {
  let scope = findAttribute(element, 'scope')
  if (scope === null) {
    return 'columnheader'
  }
  let value = scope ? readValue(scope) : undefined
  return typeof value === 'string' ?
      (scopeRoles.get(value.toLowerCase()) ?? null)
    : null
}

/**
 * Reads the role of an image: presentational with an empty `alt`, an image with
 * another `alt` or none.
 *
 * @param element - Opening tag of an `img` element.
 * @returns `presentation`, `img`, or null when the source does not show the
 *   text of `alt`.
 */
function getImageRole(element: JSXOpeningElement): string | null {
  let alt = findAttribute(element, 'alt')
  if (alt === null) {
    return 'img'
  }
  let text = alt ? readValue(alt) : undefined
  if (typeof text !== 'string') {
    return null
  }
  return text === '' ? 'presentation' : 'img'
}

/**
 * Tells whether an element has a name from a non-empty `aria-label` or
 * `aria-labelledby` text, which makes a form or a section a landmark.
 *
 * @param element - Opening tag.
 * @returns Whether the source shows such a name.
 */
function isNamed(element: JSXOpeningElement): boolean {
  return ['aria-labelledby', 'aria-label'].some(name => {
    let attribute = findAttribute(element, name)
    let value = attribute ? readValue(attribute) : undefined
    return typeof value === 'string' && value.trim() !== ''
  })
}

/**
 * Tells whether the attribute that decides a name of an element (see
 * `findAttribute`) has a value that the source shows as a string: a quoted
 * value or a braced string literal.
 *
 * @param attribute - The attribute, null when nothing sets the name, or
 *   undefined when a spread may set it.
 * @returns Whether the value is such a string.
 */
function isString(attribute: JSXAttribute | undefined | null): boolean {
  if (!attribute) {
    return false
  }
  return typeof readValue(attribute) === 'string'
}
