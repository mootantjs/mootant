import type { Node } from 'oxc-parser'

import type { ImportedName } from './imported-name'
import type { Binding } from './binding'

/**
 * Names declared in a file and what every identifier resolves to.
 */
export interface ScopeAnalysis {
  /**
   * What every type name of the top level of the program imports, type-only
   * imports included, or null for the name of a type alias, interface, class,
   * enum, namespace or `import x = …` alias.
   */
  topLevelTypes: ReadonlyMap<string, ImportedName | null>

  /**
   * Nodes that declare type parameters, by parameter name, in source order:
   * functions, methods, classes, interfaces and type aliases. Those that a
   * component declares in an attribute of its script tag have no node.
   */
  typeParameters: ReadonlyMap<string, readonly Node[]>

  /**
   * What the import that a type name refers to reads, type-only imports
   * included, or null when this is not known. The names are those of type
   * references, of the `extends` clauses of interfaces and of the `implements`
   * clauses of classes; of a dotted name, its root, such as `dayjs` in
   * `dayjs.Dayjs`. A name is missing when no import declares it, or when a
   * nearer declaration does: for a type name, a type alias, interface, class,
   * enum or type parameter; for a root, a namespace or an enum. What a name
   * reads is not known for the alias of an `import x = …`, for a source phase
   * import, and when a body between the name and the import may declare the
   * name itself: that of an enum with such a member, of a global or module
   * declaration, which other files may extend, and of a namespace with another
   * body in the program.
   */
  typeImports: ReadonlyMap<Node, ImportedName | null>

  /**
   * Same-file type alias, interface, class or enum that every resolved type
   * name refers to, looked up through the scopes around the name; the first
   * declaration of a name in a scope wins, and a class expression declares its
   * name only inside itself. The names are those of type references, of the
   * `extends` clauses of interfaces and of the `implements` clauses of classes.
   * Names declared elsewhere, those that a nearer import declares and roots of
   * dotted names are missing.
   */
  typeReferences: ReadonlyMap<Node, Node>

  /**
   * Binding of every resolved reference and of every binding identifier.
   * References include the `JSXIdentifier` of a component tag and the root of a
   * member tag, such as `ui` in `<ui.Panel />`, in opening and closing tags
   * (see `SourceCode.getBinding`). Globals and undeclared names are missing.
   */
  bindings: ReadonlyMap<Node, Binding>

  /**
   * Type names, as in `typeImports`, that nothing in the program declares:
   * global types, undeclared names and, in a component, names that another
   * program of the file declares.
   */
  unresolvedTypes: ReadonlySet<Node>

  /**
   * Identifiers resolved by name, references (JSX component tags and roots of
   * member tags included, `this` in `<this.Panel />` not) and the names of
   * `typeof` type queries, that no declaration of the program binds: globals,
   * undeclared names and, in a component, names that another program of the
   * file declares.
   */
  unresolved: ReadonlySet<Node>

  /**
   * Identifiers resolved by name that TypeScript may resolve to what the
   * analysis does not follow: a member of a namespace or enum around them,
   * which it compiles as a member access such as `N.name`, or an ambient
   * namespace. Before the scopes around the body of a namespace, TypeScript
   * looks a name up among the values that the namespace exports, from any of
   * its declarations, and among those of the namespaces that a dotted name such
   * as `A.B` declares; before the scopes around the body of an enum, among the
   * members of every declaration of the enum. Declarations merge when they sit
   * in the same scope or are exported from the same namespace. The set holds,
   * at any depth in such a body, the names that no scope on the way declares
   * and that the namespace exports: each variable, function, class, enum,
   * namespace (even one that holds only types) and `import x = …` alias
   * declared with `export`, each name of an `export {…}` statement unless it is
   * type-only or its local name is a type alias or interface, each of these
   * declarations but the alias in an ambient body without `export {…}`, `export
   * `, `export =` or `export default` statements, where `export` is implied,
   * and the next name of a dotted name. In the body of an enum, it holds the
   * names of the members; in the body of a global or module declaration, which
   * declarations in other files may extend, every name that no scope on the way
   * declares. It also holds the name of a `declare namespace M`, which declares
   * no binding as it runs no code, in the scope that holds the namespace and
   * below, and in the other bodies of its namespace when it is exported; a
   * namespace in `declare global` names a global, as an undeclared name does,
   * and its name is not in the set outside that body. The analysis sees one
   * program, so these members are not in the set: those that a module
   * augmentation (`declare module './a' { namespace N { … } }`), in another
   * file or in this one, adds to an exported namespace or enum; those that
   * another file of a script adds to a top-level one; and in a Vue component,
   * those of a namespace of the same name in the other script block, which Vue
   * moves to the module with the namespaces of `<script setup>`. `bindings` or
   * `unresolved` may hold the names of the set too.
   */
  ambiguous: ReadonlySet<Node>

  /**
   * Whether the program has code that may read, write and shadow its names
   * where the analysis does not see it: a direct `eval` call, a `with`
   * statement or a TypeScript namespace that is not ambient. A call may be a
   * direct `eval` when it is not optional and its callee, through parentheses
   * and TypeScript expression wrappers, is the name `eval`, however the file
   * binds that name: the call is direct whenever the name holds the built-in
   * `eval` at run time. Any other call of `eval` runs in the global scope. Any
   * namespace or module declaration that is not ambient makes the program
   * opaque, at any depth, because TypeScript resolves bare names across its
   * bodies and may drop it when it emits no code. A declaration is ambient when
   * it has `declare` or sits in an ambient one, such as a namespace in `declare
   * global`, and its body runs no code.
   */
  opaque: boolean
}
