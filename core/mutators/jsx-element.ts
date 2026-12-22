import type {
  JSXOpeningElement,
  JSXAttribute,
  JSXElement,
  JSXText,
  Node,
} from 'oxc-parser'

import type { MutatorContext } from '../../types/mutator/mutator-context'
import type { Replacement } from '../../types/mutator/replacement'
import type { SourceCode } from '../../types/source/source-code'
import type { Mutator } from '../../types/mutator/mutator'

import { getSemanticKind } from './shared/get-semantic-kind'
import { isSvgDescendant } from './shared/is-svg-descendant'
import { isIntrinsicTag } from '../syntax/is-intrinsic-tag'
import { isImplicitRole } from './shared/is-implicit-role'
import { getInputType } from './shared/get-input-type'
import { walkTree } from '../tree/walk-tree'

/**
 * Character references of JSX text, such as `&nbsp;`, `&#160;` and `&#xA0;`.
 */
const REFERENCE_PATTERN = /&(?:#(?:x[\da-f]+|\d+)|[\da-z]+);/giu

/**
 * Letter or digit of a caption.
 */
const WORD_PATTERN = /[\p{L}\p{N}]/u

/**
 * JSX text that compilers drop or fold away: spaces, tabs and line breaks.
 */
const BLANK_PATTERN = /^[\t\n\r ]*$/u

/**
 * Tags of the elements that a label labels when it wraps them, even without a
 * `for` attribute; an input of type `hidden` is not one.
 */
let labelableTags = new Set([
  'progress',
  'textarea',
  'button',
  'output',
  'select',
  'input',
  'meter',
])

/**
 * Changes what an element shows, how it is named and linked, and what it
 * receives, with one fixed set of edits on built-in elements, by the table of
 * `getSemanticKind`. A braced read (a name or a member, optional chains
 * included) of a text, state, role or type attribute becomes `undefined`, and
 * one of a flag, such as `disabled`, becomes `false`; a destination, `href` or
 * `action`, becomes `''` from a read or a call, and so does `to` or `href` of a
 * component, the only props of components it changes. A flag without a value
 * becomes `={false}` and a quoted role is removed, unless the element has that
 * role anyway (see `isImplicitRole`). The spread of a read, such as
 * `{...props}`, is removed from a built-in element outside an `<svg>` element.
 * A read rendered as a child of a built-in element or a fragment becomes
 * `null`, unless the hints make it only a boolean, `null` or `undefined`, which
 * render nothing anyway. A caption, a text that is the only child of a built-in
 * element apart from white space and empty braces, is removed when it has a
 * letter or a digit once its character references are left out; its focus is
 * the text without the white space around it. The `htmlFor` or `for` link of a
 * label to a control that the label wraps stays, since the label still labels
 * it; its other attributes change as on any element. Changes that remove or add
 * attributes or text are written on the element (see `getJsxHost`); a caption
 * is the only child of its element, so the copy stays small.
 */
export let jsxElement: Mutator = {
  create(context) {
    let { sourceCode, syntax } = context
    return {
      JSXSpreadAttribute(node, parent) {
        let element = parent as JSXOpeningElement
        return (
            isIntrinsicTag(element.name) &&
              isRead(syntax.unwrapExpression(node.argument)) &&
              !isSvgDescendant(element, sourceCode) &&
              syntax.getJsxHost(node)
          ) ?
            [{ text: '', node }]
          : []
      },
      JSXExpressionContainer({ expression }, parent) {
        if (
          !isContentHost(parent) ||
          !isRead(syntax.unwrapExpression(expression)) ||
          context.hints.isOnly(expression, ['boolean', 'null', 'undefined'])
        ) {
          return []
        }
        return [{ node: syntax.unwrapParentheses(expression), text: 'null' }]
      },
      JSXAttribute(node, parent) {
        return changeAttribute(node, parent as JSXOpeningElement, context)
      },
      JSXText(node, parent) {
        return removeCaption(node, parent, context)
      },
    }
  },
  meta: {
    description:
      'Drops forwarded JSX props or changes what an element displays and how it behaves.',
    url: 'https://mootant.org/mutators/jsx-element',
  },
}

/**
 * Changes an attribute by its kind in the table of `getSemanticKind`.
 *
 * @param attribute - Attribute of an element.
 * @param element - Opening tag.
 * @param context - Source and helpers.
 * @returns Applicable changes.
 */
function changeAttribute(
  attribute: JSXAttribute,
  element: JSXOpeningElement,
  context: MutatorContext,
): Replacement[] {
  let { sourceCode, syntax } = context
  let kind = getSemanticKind(attribute, element, sourceCode)
  let { value, name } = attribute
  if (kind === null) {
    return []
  }
  if (!value) {
    return kind === 'flag' && syntax.getJsxHost(attribute) ?
        [{ text: `${sourceCode.getText(name)}={false}`, node: attribute }]
      : []
  }
  if (value.type === 'Literal') {
    return (
        kind === 'role' &&
          !isImplicitRole(value.value, element, sourceCode) &&
          syntax.getJsxHost(attribute)
      ) ?
        [{ node: attribute, text: '' }]
      : []
  }
  if (value.type !== 'JSXExpressionContainer') {
    return []
  }
  let node = syntax.unwrapParentheses(value.expression)
  let read = syntax.unwrapExpression(node)
  if (kind === 'destination') {
    return isRead(read) || isCall(read) ? [{ text: "''", node }] : []
  }
  if (
    !isRead(read) ||
    (['htmlFor', 'for'].includes(sourceCode.getText(name)) &&
      sourceCode.getText(element.name) === 'label' &&
      wrapsLabelable(element, sourceCode))
  ) {
    return []
  }
  if (kind === 'flag') {
    return [{ text: 'false', node }]
  }
  return [
    { text: syntax.isGlobalName('undefined') ? 'undefined' : 'void 0', node },
  ]
}

/**
 * Removes a caption: the text of a built-in element that has no other child
 * apart from white space and empty braces, with a letter or a digit once its
 * character references, such as `&nbsp;` or `&times;`, are left out. The change
 * keeps the white space around the text, which JSX folds anyway, so the focus
 * is the edit itself and starts on the line of the text.
 *
 * @param node - JSX text.
 * @param parent - Element or fragment around it.
 * @param context - Source and helpers.
 * @returns The removal, or nothing for any other text.
 */
function removeCaption(
  node: JSXText,
  parent: Node | null,
  context: MutatorContext,
): Replacement[] {
  if (
    parent?.type !== 'JSXElement' ||
    !isIntrinsicTag(parent.openingElement.name) ||
    !WORD_PATTERN.test(node.value.replaceAll(REFERENCE_PATTERN, ' ')) ||
    parent.children.some(child => child !== node && !isBlank(child)) ||
    context.syntax.getJsxHost(node) !== parent
  ) {
    return []
  }
  let text = context.sourceCode.getText(node)
  let end = text.trimEnd().length
  let start = end - text.trim().length
  return [
    {
      focus: { start: node.start + start, end: node.start + end, text: '' },
      text: text.slice(0, start) + text.slice(end),
      node,
    },
  ]
}

/**
 * Tells whether an element is an input whose type, quoted or a braced string,
 * is `hidden`.
 *
 * @param element - Opening tag.
 * @returns Whether the input is hidden.
 */
function isHiddenInput(element: JSXOpeningElement): boolean {
  return element.attributes.some(attribute => {
    if (
      attribute.type !== 'JSXAttribute' ||
      attribute.name.type !== 'JSXIdentifier' ||
      attribute.name.name !== 'type'
    ) {
      return false
    }
    let value =
      attribute.value?.type === 'JSXExpressionContainer' ?
        attribute.value.expression
      : attribute.value
    return (
      value?.type === 'Literal' &&
      typeof value.value === 'string' &&
      getInputType(value.value) === 'hidden'
    )
  })
}

/**
 * Tells whether a label wraps a control that it labels without a `for`
 * attribute (see `labelableTags`), at any depth.
 *
 * @param label - Opening tag of the label.
 * @param source - Source and parent links.
 * @returns Whether the label wraps such a control.
 */
function wrapsLabelable(label: JSXOpeningElement, source: SourceCode): boolean {
  let element = source.getParent(label) as JSXElement
  return element.children.some(child => {
    let wraps = false
    walkTree(child, node => {
      if (
        node.type === 'JSXOpeningElement' &&
        labelableTags.has(source.getText(node.name)) &&
        !isHiddenInput(node)
      ) {
        wraps = true
      }
      return !wraps
    })
    return wraps
  })
}

/**
 * Matches a value read by name or member, including optional chains.
 *
 * @param node - Unwrapped value.
 * @returns Whether this expression reads a value worth clearing.
 */
function isRead(node: Node): boolean {
  return (
    (node.type === 'Identifier' && node.name !== 'undefined') ||
    node.type === 'MemberExpression' ||
    (node.type === 'ChainExpression' &&
      node.expression.type === 'MemberExpression')
  )
}

/**
 * Tells whether a JSX child is white space or empty braces, which render
 * nothing.
 *
 * @param node - Child of an element.
 * @returns Whether the child renders nothing.
 */
function isBlank(node: Node): boolean {
  return (
    (node.type === 'JSXText' && BLANK_PATTERN.test(node.value)) ||
    (node.type === 'JSXExpressionContainer' &&
      node.expression.type === 'JSXEmptyExpression')
  )
}

/**
 * Tells whether a node renders the reads in its braces as content: a built-in
 * element or a fragment. The children of a component may have to be an element,
 * a string or a function.
 *
 * @param node - Parent of a JSX expression container.
 * @returns Whether the container is a child of such a node.
 */
function isContentHost(node: Node | null): boolean {
  return (
    node?.type === 'JSXFragment' ||
    (node?.type === 'JSXElement' && isIntrinsicTag(node.openingElement.name))
  )
}

/**
 * Matches a call, including an optional one.
 *
 * @param node - Unwrapped value.
 * @returns Whether the expression calls a function.
 */
function isCall(node: Node): boolean {
  return (
    node.type === 'CallExpression' ||
    (node.type === 'ChainExpression' &&
      node.expression.type === 'CallExpression')
  )
}
