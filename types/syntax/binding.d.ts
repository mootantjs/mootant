import type { Node } from 'oxc-parser'

/**
 * Name declared in the file.
 */
export interface Binding {
  /**
   * How the name is declared. An `await using` declaration is `using`. A
   * namespace declares its name or the first name of a dotted one: `namespace
   * A.B` declares `A`. A `declare namespace` runs no code and declares no name,
   * but a namespace without `declare` in its body still declares its name
   * there.
   */
  kind:
    | 'parameter'
    | 'namespace'
    | 'function'
    | 'import'
    | 'catch'
    | 'class'
    | 'const'
    | 'using'
    | 'enum'
    | 'let'
    | 'var'

  /**
   * Identifiers that refer to the name, in source order: reads and write
   * targets, including JSX component names and roots of JSX member names. Both
   * the opening and closing tags count. The identifier that declares the name
   * is not one of the references. Some may lie outside the runtime tree of the
   * file, such as the name in `export { name }` or in an argument of a
   * decorator: check a reference with `SyntaxHelpers.isRuntimeNode` before
   * `SourceCode.getParent`, `getAncestors` or `getSlot`, which throw for it.
   */
  references: Node[]

  /**
   * Node that declares the name: a variable declarator, function, class, import
   * specifier, catch clause, enum or namespace; the root parameter node for a
   * parameter. An import, an enum, an overload signature and a declaration with
   * `declare` lie outside the runtime tree of the file (see `references`).
   */
  declaration: Node

  /**
   * Identifier that introduces the name.
   */
  identifier: Node

  /**
   * Writes of the name anywhere in the file, in source order: every assignment
   * expression whose target is the name or a pattern that contains it (the
   * whole expression), every update expression of it, and the `left` of a
   * `for...in` or `for...of` head that assigns it without declaring it.
   */
  writes: Node[]

  /**
   * Node that owns the scope of the name: the Program, a function, a block, a
   * loop head, a switch, a catch clause, a static block, a namespace body, or
   * for a parameter of a type signature, the signature: a function or
   * constructor type, or a call, construct, index or method signature.
   */
  scope: Node
}
