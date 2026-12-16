import type { Node } from 'oxc-parser'

import type { TemplateExpression } from '../../types/source/template-expression'
import type { SourceCode } from '../../types/source/source-code'
import type { TreeIndex } from '../../types/syntax/tree-index'
import type { Binding } from '../../types/syntax/binding'

/**
 * Builds the check of whether the Svelte compiler reads a name as declared, so
 * that a call of it is no rune (see `readRunePath`): a name that the program
 * declares with code that runs, or, in a template, a name that a block around
 * the code declares (see `TemplateExpression.declared`). A TypeScript
 * declaration with `declare`, such as `declare const $state: Rune`, does not
 * count: it runs no code, and the compiler strips it before it reads the
 * names.
 *
 * @param tree - Runtime tree of the program, which leaves out declarations with
 *   `declare`.
 * @param sourceCode - Source code of the program, which tells a declared name.
 * @param expressions - Template code of the program in source order, or null or
 *   omitted for a script.
 * @returns Check of a node, such as the root of a callee.
 */
export function createDeclarationCheck(
  tree: TreeIndex,
  sourceCode: Pick<SourceCode, 'getBinding'>,
  expressions?: readonly TemplateExpression[] | null,
): (node: Node) => boolean {
  return node => {
    let binding = sourceCode.getBinding(node)
    if (binding !== null) {
      return runsCode(tree, binding)
    }
    let declared = expressions?.findLast(
      expression => expression.start <= node.start,
    )?.declared
    return node.type === 'Identifier' && declared?.includes(node.name) === true
  }
}

/**
 * Tells whether a binding comes from code that runs, and not from a TypeScript
 * declaration with `declare`, such as `declare const $state: Rune`. A variable
 * declarator lies outside the runtime tree exactly when the declaration around
 * it has `declare`.
 *
 * @param tree - Runtime tree of the program.
 * @param binding - Binding of a name.
 * @returns Whether the declaration of the binding runs.
 */
function runsCode(tree: TreeIndex, binding: Binding): boolean {
  let { declaration } = binding
  if (declaration.type === 'VariableDeclarator') {
    return tree.slots.has(declaration)
  }
  return !('declare' in declaration) || declaration.declare !== true
}
