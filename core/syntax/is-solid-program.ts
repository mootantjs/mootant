import type { JSXOpeningElement, Program } from 'oxc-parser'

import type { ParsedFile } from '../../types/source/parsed-file'
import type { TreeIndex } from '../../types/syntax/tree-index'

import { isIntrinsicTag } from './is-intrinsic-tag'

/**
 * Module of the runtime that Solid's compiler builds JSX for: `solid-js` or one
 * of its subpaths, such as `solid-js/web`. The runtimes `solid-js/h` and
 * `solid-js/html` are left out: they build elements from calls and tagged
 * templates at run time, without the compiler.
 */
const SOLID_MODULE = /^solid-js(?!\/h(?:tml)?(?:\/|$))(?:\/|$)/u

/**
 * Npm scope of the packages of Solid, such as its router.
 */
// spell-checker: disable-next-line
const SOLID_SCOPE = '@solidjs/'

/**
 * Module that a comment names as the JSX import source of the file.
 */
const JSX_IMPORT_SOURCE = /@jsxImportSource\s+(?<source>[^\s*]+)/u

/**
 * Namespaces of JSX attributes that only Solid's compiler accepts.
 */
let solidNamespaces = new Set([
  // spell-checker: disable-next-line
  'oncapture',
  'prop',
  'attr',
  'bool',
  'use',
  'on',
])

/**
 * Tells whether Solid's compiler likely builds the JSX of a program, from its
 * syntax alone: the program imports or re-exports `solid-js` or one of its
 * subpaths (see `SOLID_MODULE`) or a package of the npm scope of Solid,
 * type-only imports included, a comment names `solid-js` or such a subpath as
 * the JSX import source, or an attribute of a built-in element (see
 * `isIntrinsicTag`) is one that only Solid's compiler accepts, in a namespace
 * such as `use:` or `on:`, or `classList`. The runtimes `solid-js/h` and
 * `solid-js/html` build elements without the compiler, so they are no sign;
 * neither is such an attribute of a component, which any JSX passes on as a
 * prop. A Solid file with none of these, such as a component without imports,
 * reads as no Solid program.
 *
 * @param parsed - Program and comments of the file.
 * @param tree - Runtime tree of the program, whose JSX attributes are read when
 *   imports and comments do not tell.
 * @returns Whether the program is a Solid program.
 */
export function isSolidProgram(parsed: ParsedFile, tree: TreeIndex): boolean {
  return (
    importsSolid(parsed.program) ||
    parsed.comments.some(comment => {
      let source = JSX_IMPORT_SOURCE.exec(comment.value)?.groups?.['source']
      return source !== undefined && SOLID_MODULE.test(source)
    }) ||
    tree.order.some(
      node =>
        node.type === 'JSXAttribute' &&
        (node.name.type === 'JSXNamespacedName' ?
          solidNamespaces.has(node.name.namespace.name)
        : node.name.name === 'classList') &&
        isIntrinsicTag(
          (tree.slots.get(node)!.parent as JSXOpeningElement).name,
        ),
    )
  )
}

/**
 * Tells whether a program imports or re-exports a module of Solid.
 *
 * @param program - Root of the file.
 * @returns Whether a declaration at the top level names such a module.
 */
function importsSolid(program: Program): boolean {
  return program.body.some(
    statement =>
      (statement.type === 'ImportDeclaration' ||
        statement.type === 'ExportAllDeclaration' ||
        statement.type === 'ExportNamedDeclaration') &&
      statement.source !== null &&
      (SOLID_MODULE.test(statement.source.value) ||
        statement.source.value.startsWith(SOLID_SCOPE)),
  )
}
