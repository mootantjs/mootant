import type { Node } from 'oxc-parser'

import type { ScopeAnalysis } from '../../types/syntax/scope-analysis'
import type { ImportedName } from '../../types/syntax/imported-name'
import type { SourceCode } from '../../types/source/source-code'
import type { ParsedFile } from '../../types/source/parsed-file'
import type { TreeIndex } from '../../types/syntax/tree-index'

import { getSourcePosition } from './get-source-position'
import { removeListElement } from './remove-list-element'
import { getOperatorRange } from './get-operator-range'
import { replaceOperator } from './replace-operator'
import { findTokenStart } from './find-token-start'
import { readImport } from '../syntax/read-import'
import { getSlot } from '../tree/get-slot'
import { editText } from './edit-text'

/**
 * What the names of a program resolve to.
 */
interface ProgramNames {
  /**
   * What every name that the other script blocks of a component declare at
   * their top level imports, or null for a name they declare otherwise (see
   * `getSharedImports`); empty when omitted.
   */
  sharedImports?: ReadonlyMap<string, ImportedName | null>

  /**
   * Scope analysis of the program.
   */
  scopes: ScopeAnalysis
}

/**
 * Binds the text of a parsed file, its runtime tree and what its names resolve
 * to into the `sourceCode` object of the mutator context: the file fields, tree
 * navigation, name resolution, positions, token lookup and the builders of
 * replacement texts.
 *
 * @param parsed - Parsed file.
 * @param tree - Runtime tree of the file.
 * @param names - Scope analysis of the file and the imports that the other
 *   script blocks of a component share with it.
 * @returns The source code of the file as mutators see it.
 */
export function createSourceCode(
  parsed: ParsedFile,
  tree: TreeIndex,
  names: ProgramNames,
): SourceCode {
  let { sharedImports = new Map(), scopes } = names
  let { sourceType, lineStarts, language, comments, program, text } = parsed
  return {
    getAncestors(node: Node): Node[] {
      let ancestors: Node[] = []
      let { parent } = getSlot(tree, node)
      while (parent) {
        ancestors.push(parent)
        ;({ parent } = getSlot(tree, parent))
      }
      return ancestors.toReversed()
    },
    replaceOperator: (node, operator) =>
      replaceOperator(parsed, node, operator),
    removeListElement: (node, index) => removeListElement(parsed, node, index),
    getImport: identifier => readImport(scopes, identifier, sharedImports),
    findTokenStart: (start, end) => findTokenStart(parsed, start, end),
    getBinding: identifier => scopes.bindings.get(identifier) ?? null,
    getPosition: offset => getSourcePosition(lineStarts, offset),
    getOperatorRange: node => getOperatorRange(parsed, node),
    editText: (node, edits) => editText(parsed, node, edits),
    getText: node => text.slice(node.start, node.end),
    getParent: node => getSlot(tree, node).parent,
    getSlot: node => getSlot(tree, node),
    sourceType,
    language,
    comments,
    program,
    text,
  }
}
