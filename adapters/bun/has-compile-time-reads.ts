import type { Node } from 'oxc-parser'

import { getParserOptions } from '../../core/parser/get-parser-options'
import { unwrapExpression } from '../../core/tree/unwrap-expression'
import { parseProgram } from '../../core/parser/parse-program'
import { PACKAGES_PATTERN } from '../shared/packages-pattern'
import { walkTree } from '../../core/tree/walk-tree'

/**
 * The word `glob` where it may be the name of a member: after a dot, with
 * nothing but comments between.
 */
const GLOB = /\bglob\b(?<=(?:[\n\r.]|\*\/)\s*glob)/u

/**
 * A word that `import.meta` has.
 */
const META = /\bmeta\b/u

/**
 * What makes an import one of a macro: its type, or the start of its name.
 */
const MACRO = /["'`]macro["':`]/u

/**
 * Tells whether Bun may read files that nobody can name while it compiles a
 * module: for a macro, which may read anything, and for `import.meta.glob`,
 * which lists folders. Only a module with the words of either is parsed, and
 * one that cannot be parsed, such as a component, counts by them alone. A
 * module of an installed package may list folders of the project too, but Bun
 * runs no macro there.
 *
 * @param file - Absolute path of the module.
 * @param text - What it holds.
 * @returns Whether it may.
 */
export function hasCompileTimeReads(file: string, text: string): boolean {
  let installed = PACKAGES_PATTERN.test(file)
  let glob = GLOB.test(text) && META.test(text)
  if (!glob && (installed || !MACRO.test(text))) {
    return false
  }
  let options = getParserOptions(file)
  if (options === null) {
    return true
  }
  let { result, errors } = parseProgram(file, text, {
    topLevelReturn: false,
    length: text.length,
    options,
  })
  if (errors.length > 0) {
    return true
  }
  let found = false
  walkTree(result.program, node => {
    found ||= isGlob(node) || (!installed && isMacro(node))
    return !found
  })
  return found
}

/**
 * Tells whether a node is a call of `import.meta.glob`.
 *
 * @param node - Node of a module.
 * @returns Whether it is.
 */
function isGlob(node: Node): boolean {
  if (node.type !== 'CallExpression') {
    return false
  }
  let callee = unwrapExpression(node.callee)
  return (
    callee.type === 'MemberExpression' &&
    callee.property.type === 'Identifier' &&
    callee.property.name === 'glob' &&
    unwrapExpression(callee.object).type === 'MetaProperty'
  )
}

/**
 * Tells whether a node imports a macro.
 *
 * @param node - Node of a module.
 * @returns Whether it does.
 */
function isMacro(node: Node): boolean {
  return (
    node.type === 'ImportDeclaration' &&
    (node.source.value.startsWith('macro:') ||
      node.attributes.some(({ value }) => value.value === 'macro'))
  )
}
