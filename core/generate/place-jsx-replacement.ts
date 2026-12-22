import type { JSXFragment, JSXElement, Node } from 'oxc-parser'

import type { Replacement } from '../../types/mutator/replacement'
import type { ParsedFile } from '../../types/source/parsed-file'
import type { TreeIndex } from '../../types/syntax/tree-index'
import type { TextEdit } from '../../types/source/text-edit'

import { isWholeJsxElement } from '../syntax/is-whole-jsx-element'
import { parseExpression } from '../text/parse-expression'
import { getJsxHost } from '../syntax/get-jsx-host'
import { editText } from '../text/edit-text'

/**
 * Character of the white space that JSX drops around the lines of a text.
 */
const BLANK = /[\t\n\r ]/u

/**
 * JSX text of white space alone: spaces, tabs and line breaks.
 */
const BLANK_TEXT = /^[\t\n\r ]*$/u

/**
 * Line break.
 */
const LINE_BREAK = /[\n\r]/u

/**
 * Number of the children of each element or fragment apart from white space and
 * empty braces, counted once per parent.
 */
let childCounts = new WeakMap<Node, number>()

/**
 * Change of a JSX node placed on the element or fragment that hosts it.
 */
interface JsxPlacement {
  /**
   * Replacement of the host; the replacement as it is when its node hosts
   * itself or is no node that a host carries (see `getJsxHost`); null when no
   * element or fragment around its node can host it.
   */
  replacement: Replacement | null

  /**
   * Number of the children of the parent apart from white space and empty
   * braces, when the change is of a child that the host of its parent carries,
   * each of whose changes takes a copy of the parent; null for any other
   * change.
   */
  copies: number | null
}

/**
 * Places a change of a JSX node on the element or fragment that hosts it (see
 * `getJsxHost`). An element or fragment in a value position hosts any change of
 * itself. Among children it hosts its replacement when the text reads as
 * exactly one element or fragment (see `isWholeJsxElement`); any other text,
 * such as two elements or a JSX text, takes the host of the parent, so the
 * children around it read the text as written. Removing an element or fragment
 * from children, by an empty text for it or for its self-closing tag, also
 * takes the host of the parent, since it changes the number of children and can
 * join two texts. A change of a JSX text or of an expression container among
 * children is carried by the host of its parent too. Each such change of a
 * child takes a copy of the parent, so the placement counts the children of the
 * parent apart from white space and empty braces. An empty text for an element
 * or fragment anywhere else, such as the value of an attribute, keeps the
 * element as its node. The replaced node is the focus of a change on a host
 * unless the mutator gives one; a text without one has as its focus the text
 * without the runs of white space with a line break at either end, which JSX
 * drops, and the text written in its place without such runs. An empty text for
 * such a text removes only its focus and keeps those runs, which JSX drops
 * anyway, so the change is its focus. Removing a spread attribute that stands
 * between two names keeps them apart (see `editText`); a JSX text joins the
 * code around it as written.
 *
 * @param replacement - Proposal of the mutator.
 * @param file - File the node belongs to and its runtime tree.
 * @param file.parsed - Text of the file.
 * @param file.tree - Runtime tree of the file.
 * @returns The proposal on its host, with the copies of the parent that the
 *   changes of its children take, if it changes a child.
 */
export function placeJsxReplacement(
  replacement: Replacement,
  file: { parsed: ParsedFile; tree: TreeIndex },
): JsxPlacement {
  let { parsed, tree } = file
  let { node, text } = replacement
  let removed = text === '' ? getRemovedElement(tree, node) : null
  if (removed) {
    let slot = tree.slots.get(removed)!
    if (slot.key !== 'children') {
      return { replacement: { ...replacement, node: removed }, copies: null }
    }
    return liftChild(replacement, slot.parent!, file)
  }
  let host = getJsxHost(tree, node)
  if (!host) {
    return {
      replacement: isCarried(tree, node) ? null : replacement,
      copies: null,
    }
  }
  let { parent, key } = tree.slots.get(node)!
  if (host === node) {
    return key !== 'children' || readsAsElement(text, parsed) ?
        { copies: null, replacement }
      : liftChild(replacement, parent!, file)
  }
  return {
    copies:
      key === 'children' ?
        countChildren(parent as JSXFragment | JSXElement)
      : null,
    replacement: liftChange(replacement, host, parsed),
  }
}

/**
 * Writes a change of a JSX node into the text of its host, with the node as its
 * focus unless the mutator gives one; a JSX text drops the runs of white space
 * with a line break at its ends from its focus (see `getTextFocus`), and an
 * empty text for it removes only that focus.
 *
 * @param replacement - Proposal of the mutator.
 * @param host - Element or fragment that hosts the change.
 * @param parsed - Text of the file.
 * @returns The change as a replacement of the host.
 */
function liftChange(
  replacement: Replacement,
  host: JSXFragment | JSXElement,
  parsed: ParsedFile,
): Replacement {
  let { node, text } = replacement
  let edit = { start: node.start, end: node.end, text }
  let focus =
    replacement.focus ??
    (node.type === 'JSXText' ? getTextFocus(parsed, edit) : edit)
  let { start, end } = text === '' && !replacement.focus ? focus : edit
  return {
    ...replacement,
    text:
      node.type === 'JSXAttribute' || node.type === 'JSXSpreadAttribute' ?
        editText(parsed, host, [edit])
      : parsed.text.slice(host.start, start) +
        text +
        parsed.text.slice(end, host.end),
    node: host,
    focus,
  }
}

/**
 * Tells whether an element or fragment around a JSX node carries a change of
 * it: the node is an attribute, a spread attribute, an opening tag, a text, an
 * expression container among children, or an element or fragment as the value
 * of an attribute. An element or fragment among children carries its own
 * change, or passes it to the host of its parent (see `liftChild`).
 *
 * @param tree - Runtime tree.
 * @param node - Node of the replacement.
 * @returns Whether a change of the node needs a host around it.
 */
function isCarried(tree: TreeIndex, node: Node): boolean {
  let slot = tree.slots.get(node)
  switch (node.type) {
    case 'JSXExpressionContainer':
      return slot?.key === 'children'
    case 'JSXSpreadAttribute':
    case 'JSXOpeningElement':
    case 'JSXAttribute':
    case 'JSXText':
      return slot !== undefined
    case 'JSXFragment':
    case 'JSXElement':
      return slot?.parent?.type === 'JSXAttribute'
    default:
      return false
  }
}

/**
 * Counts the children of an element or fragment apart from texts of white space
 * alone and empty braces, once per parent.
 *
 * @param parent - Element or fragment.
 * @returns Number of its other children.
 */
function countChildren(parent: JSXFragment | JSXElement): number {
  let count = childCounts.get(parent)
  if (count === undefined) {
    count = parent.children.filter(
      child =>
        (child.type !== 'JSXText' || !BLANK_TEXT.test(child.value)) &&
        (child.type !== 'JSXExpressionContainer' ||
          child.expression.type !== 'JSXEmptyExpression'),
    ).length
    childCounts.set(parent, count)
  }
  return count
}

/**
 * Finds the part of a JSX text that keeps its ends: the text without the run of
 * spaces, tabs and line breaks at either end when that run holds a line break.
 *
 * @param value - Text as written.
 * @returns Offsets of the start and the end of that part in the text.
 */
function trimLineBreaks(value: string): [number, number] {
  let start = 0
  while (start < value.length && BLANK.test(value[start]!)) {
    start += 1
  }
  if (!LINE_BREAK.test(value.slice(0, start))) {
    start = 0
  }
  let end = value.length
  while (end > start && BLANK.test(value[end - 1]!)) {
    end -= 1
  }
  if (!LINE_BREAK.test(value.slice(end))) {
    end = value.length
  }
  return [start, end]
}

/**
 * Places the change of a child of an element or fragment on the host of that
 * parent, with the children of the parent that such changes take copies of.
 *
 * @param replacement - Proposal of the mutator.
 * @param parent - Element or fragment whose child the change replaces.
 * @param file - File the node belongs to and its runtime tree.
 * @param file.parsed - Text of the file.
 * @param file.tree - Runtime tree of the file.
 * @returns The change on the host of the parent, or no replacement when no
 *   element or fragment around the parent can host it.
 */
function liftChild(
  replacement: Replacement,
  parent: Node,
  file: { parsed: ParsedFile; tree: TreeIndex },
): JsxPlacement {
  let host = getJsxHost(file.tree, parent)
  return host ?
      {
        copies: countChildren(parent as JSXFragment | JSXElement),
        replacement: liftChange(replacement, host, file.parsed),
      }
    : { replacement: null, copies: null }
}

/**
 * Finds the element or fragment that an empty text removes: the node itself, or
 * the element of a self-closing tag.
 *
 * @param tree - Runtime tree.
 * @param node - Node of the replacement.
 * @returns The removed element or fragment, or null when the node is neither
 *   one of the runtime tree nor a self-closing tag.
 */
function getRemovedElement(
  tree: TreeIndex,
  node: Node,
): JSXFragment | JSXElement | null {
  let slot = tree.slots.get(node)
  if (!slot) {
    return null
  }
  if (node.type === 'JSXElement' || node.type === 'JSXFragment') {
    return node
  }
  return node.type === 'JSXOpeningElement' && node.selfClosing ?
      (slot.parent as JSXElement)
    : null
}

/**
 * Narrows the change of a JSX text to the text without the runs of white space
 * with a line break at either end, which JSX drops, so the focus starts on the
 * line of the text, and drops such runs from the text written in its place. A
 * text of white space alone keeps its whole range.
 *
 * @param parsed - Text of the file.
 * @param edit - Range of the JSX text and the text written in its place.
 * @returns Focus of the change.
 */
function getTextFocus(parsed: ParsedFile, edit: TextEdit): TextEdit {
  let [first, last] = trimLineBreaks(parsed.text.slice(edit.start, edit.end))
  if (last <= first) {
    return edit
  }
  let [start, end] = trimLineBreaks(edit.text)
  return {
    text: edit.text.slice(start, end),
    start: edit.start + first,
    end: edit.start + last,
  }
}

/**
 * Tells whether a text written in place of an element or fragment among
 * children reads as exactly one element or fragment there (see
 * `isWholeJsxElement`), so it can take the place of the child in braces.
 *
 * @param text - Text of the replacement.
 * @param parsed - File the text is written in, whose language it is read in.
 * @returns Whether the text is one element or fragment.
 */
function readsAsElement(text: string, parsed: ParsedFile): boolean {
  return (
    text.startsWith('<') &&
    text.endsWith('>') &&
    isWholeJsxElement(
      parseExpression(text, parsed.lang)?.expression ?? null,
      text,
    )
  )
}
