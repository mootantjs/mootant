import type {
  Function as FunctionNode,
  ArrowFunctionExpression,
  Node,
} from 'oxc-parser'

import type { TextContext } from '../../types/source/text-context'
import type { ParsedFile } from '../../types/source/parsed-file'
import type { TreeIndex } from '../../types/syntax/tree-index'

import { getReplacementKind } from './get-replacement-kind'
import { parseExpression } from '../text/parse-expression'
import { parseStatement } from '../text/parse-statement'

/**
 * Functions whose flags decide what `await` and `yield` mean in their body.
 */
let functionTypes = new Set<string>([
  'ArrowFunctionExpression',
  'FunctionDeclaration',
  'FunctionExpression',
])

/**
 * Reads the text of a replacement where the mutant switch writes it in place of
 * its node: the text of a statement as a statement list in braces, any other
 * text as one expression in parentheses (see `parseStatement`). The text is
 * read in the language of the program and in a function like the nearest one
 * around the node, async, a generator or neither, so `await` and `yield` mean
 * what they mean there. Outside any function the text stands in a function that
 * is async in a module, where `await` works at the top level. Rules the parser
 * checks only for a whole file, such as the target of a `break`, and the rules
 * of class bodies are left to the parse of the switched file (see
 * `checkSwitchedParse`).
 *
 * @param text - Text written in place of the node.
 * @param node - Node the text replaces.
 * @param file - Parsed file of the node and its runtime tree.
 * @param file.parsed - Language and source type of the program.
 * @param file.tree - Runtime tree of the file, which leads to the function
 *   around the node.
 * @returns The expression the text reads as, without the parentheses, or the
 *   block of its statements; null when it reads as neither.
 */
export function readReplacementText(
  text: string,
  node: Node,
  file: { parsed: ParsedFile; tree: TreeIndex },
): Node | null {
  let { lang } = file.parsed
  let context = getTextContext(node, file)
  if (getReplacementKind(node) === 'block') {
    return parseStatement(`{${text}}`, lang, context)
  }
  return parseExpression(text, lang, context)?.expression ?? null
}

/**
 * Finds what `await` and `yield` mean where a node stands: the flags of the
 * nearest function around it, or outside any function those of a function that
 * is async in a module.
 *
 * @param node - Node to start from.
 * @param file - Parsed file of the node and its runtime tree.
 * @param file.parsed - Source type of the program.
 * @param file.tree - Runtime tree of the file.
 * @returns Source type and the kind of function to read a text in.
 */
function getTextContext(
  node: Node,
  file: { parsed: ParsedFile; tree: TreeIndex },
): TextContext {
  let { sourceType } = file.parsed
  let slot = file.tree.slots.get(node)
  while (slot?.parent) {
    let { parent } = slot
    if (functionTypes.has(parent.type)) {
      let { generator, async } = parent as
        ArrowFunctionExpression | FunctionNode
      return { sourceType, generator, async }
    }
    slot = file.tree.slots.get(parent)
  }
  return { async: sourceType === 'module', generator: false, sourceType }
}
