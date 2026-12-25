import type { Program, Comment, Node } from 'oxc-parser'

import type { OperatorExpression } from '../syntax/operator-expression'
import type { ListExpression } from '../syntax/list-expression'
import type { ImportedName } from '../syntax/imported-name'
import type { SourcePosition } from './source-position'
import type { NodeSlot } from '../syntax/node-slot'
import type { SourceRange } from './source-range'
import type { Binding } from '../syntax/binding'
import type { TextEdit } from './text-edit'

/**
 * Parsed file as mutators see it: text, comments, tree navigation, name
 * resolution, token lookup and builders of replacement texts.
 */
export interface SourceCode {
  /**
   * Returns the text of the node with its operator replaced. Inserts a space
   * where the new operator would merge with an adjacent character and
   * parenthesizes an operand whose grouping would otherwise change.
   */
  replaceOperator(node: OperatorExpression, operator: string): string

  /**
   * Returns the text of the node with one element of its comma-separated list
   * removed: an array element, an object member or a call argument. To remove
   * just that element, return an empty text for it instead (see
   * `Replacement.text`): the mutated file is the same, and the mutant gets the
   * element as its focus.
   */
  removeListElement(node: ListExpression, index: number): string

  /**
   * Returns the text of the node with the edits applied. Edits must lie inside
   * the node and must not overlap.
   */
  editText(node: Node, edits: readonly TextEdit[]): string

  /**
   * Range of the operator token of the node.
   */
  getOperatorRange(node: OperatorExpression): SourceRange

  /**
   * First offset in the range that is not whitespace, a comment or a
   * parenthesis, or -1 when there is none.
   */
  findTokenStart(start: number, end: number): number

  /**
   * What the value import that an identifier refers to or declares reads: one
   * export, such as `{ kind: 'named', source: 'react', name: 'useEffect' }`,
   * where the name of a default import is `default`, or the namespace object of
   * a module, such as `{ kind: 'namespace', source: 'react', name: null }` for
   * `import * as React from 'react'`. In a script block of a Vue or Svelte
   * component, a name that the block does not declare is looked up among the
   * top-level imports of the other script blocks, which share one module with
   * it. Null for any other declaration, such as a parameter that shadows an
   * import, for a type-only import, `import x = …` and `import source x`, for
   * globals and undeclared names, and for nodes that are not identifiers. In a
   * type, only the bare name of a `typeof` query is resolved: `React` in
   * `typeof React`, not in `typeof React.useEffect`; for the name of a type see
   * `getTypeImport`. Null as well where TypeScript may resolve the name to a
   * member of a namespace or enum around it, or to an ambient namespace (see
   * `ScopeAnalysis.ambiguous`): in the body of a namespace, for a value that
   * the namespace exports, from this or another of its declarations, and for a
   * name that its dotted name declares, such as `B` in the body of `namespace
   * A.B`; in the body of an enum, for the name of a member of any of its
   * declarations; for any name in the body of a global or module declaration;
   * and for the name of a `declare namespace`. Only the declarations of the
   * identifier's own program count: a member that a module augmentation
   * (`declare module './a'`), even in this file, a script in another file or,
   * in a Vue component, a namespace of the same name in the other script block
   * adds may hide the import where this method returns it. So may a declaration
   * in the body of a function for a `typeof` query in its return type, type
   * parameters or parameter types. JSX tag names follow the same rules as in
   * `getBinding`. Names in the template of a component are not resolved, even
   * those a script block imports.
   */
  getImport(identifier: Node): ImportedName | null

  /**
   * What the import that the name of a type refers to reads, type-only imports
   * included, in the form `getImport` gives. Pass the identifier of a type
   * reference, or of a name in the `extends` clause of an interface or the
   * `implements` clause of a class; for a dotted name, its root, such as
   * `dayjs` in `dayjs.Dayjs`. A script block of a component sees the imports of
   * the other script blocks, as in `getImport`. Null for a name that something
   * else in scope declares as a type: a type alias, interface, class, enum or
   * type parameter, those that a component declares in the `generic` attribute
   * of Vue or the `generics` attribute of Svelte included; for the root of a
   * dotted name, a namespace or an enum. A value of the same name, such as a
   * parameter, hides no import. Null as well for `import x = …` and `import
   * source x`, for globals and undeclared names, for any other node and in the
   * template of a component. The body of a global or module declaration, or of
   * a namespace that the file declares more than once, may see types of another
   * declaration, so there an import from outside the body gives null too.
   */
  getTypeImport(name: Node): ImportedName | null

  /**
   * Declaration that an identifier refers to or declares, in the same program:
   * the file, or the script block or template of a component that holds the
   * identifier. In an opening or closing JSX tag, pass the `JSXIdentifier` of a
   * component or the root of a member name, such as `ui` in `<ui.Panel />`. A
   * simple tag starting with a lowercase ASCII letter or containing a hyphen is
   * intrinsic. Intrinsic tags, namespaced tags and `this` in `<this.Panel />`
   * read no binding. Null for globals, undeclared names, names that another
   * block of the component declares, and nodes that are not identifiers.
   */
  getBinding(identifier: Node): Binding | null

  /**
   * Module system the parser assumed.
   */
  sourceType: 'commonjs' | 'module' | 'script'

  /**
   * 1-based line and UTF-16 column of an offset.
   */
  getPosition(offset: number): SourcePosition

  /**
   * Language family of the file.
   */
  language: 'javascript' | 'typescript'

  /**
   * Nearest ancestor that is not a ParenthesizedExpression, or null for the
   * Program.
   *
   * @throws Error - When the node is not part of the runtime tree of the file
   *   (see `SyntaxHelpers.isRuntimeNode`).
   */
  getParent(node: Node): Node | null

  /**
   * Ancestors from the Program down to the parent, without
   * ParenthesizedExpression nodes, in the order ESLint uses.
   *
   * @throws Error - When the node is not part of the runtime tree of the file
   *   (see `SyntaxHelpers.isRuntimeNode`).
   */
  getAncestors(node: Node): Node[]

  /**
   * Property of the parent that holds the node, looking through parentheses.
   *
   * @throws Error - When the node is not part of the runtime tree of the file
   *   (see `SyntaxHelpers.isRuntimeNode`).
   */
  getSlot(node: Node): NodeSlot

  /**
   * Comments of the file in source order, the hashbang excluded.
   */
  comments: readonly Comment[]

  /**
   * Source text of the node.
   */
  getText(node: Node): string

  /**
   * Root of the tree.
   */
  program: Program

  /**
   * Full text of the file as read from disk, byte order mark included.
   */
  text: string
}
