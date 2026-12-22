import type {
  Function as FunctionNode,
  ArrowFunctionExpression,
  ExportNamedDeclaration,
  TSModuleDeclaration,
  TSGlobalDeclaration,
  TSEnumDeclaration,
  ModuleExportName,
  ExportSpecifier,
  TSModuleBlock,
  JSXIdentifier,
  TSEnumMember,
  Program,
  Class,
  Node,
} from 'oxc-parser'

import type { ScopeAnalysis } from '../../types/syntax/scope-analysis'
import type { NodeSlot } from '../../types/syntax/node-slot'
import type { Binding } from '../../types/syntax/binding'

import { unwrapExpression } from '../tree/unwrap-expression'
import { isIntrinsicTag } from '../syntax/is-intrinsic-tag'
import { isNamePosition } from '../tree/is-name-position'
import { walkTree } from '../tree/walk-tree'

/**
 * Collections filled during the walk and read when names are resolved.
 */
interface Analysis {
  /**
   * Namespaces and enums that no namespace exports, by the scope they sit in
   * and then by name.
   */
  localSymbols: Map<Scope, Map<string, MemberSymbol>>

  /**
   * Namespace, module, global and enum declarations by the body they own.
   */
  memberOwners: Map<undefined | Node, MemberOwner>

  /**
   * Bodies of ambient namespace, module and global declarations, which run no
   * code.
   */
  ambientBodies: Set<undefined | Node>

  /**
   * Nodes that declare type parameters, by parameter name.
   */
  typeParameters: Map<string, Node[]>

  /**
   * Scope and name context of every visited node, for its children.
   */
  contexts: Map<Node, NodeContext>

  /**
   * Bodies of functions, which open a scope below the scope of the parameters.
   */
  functionBodies: Set<Node | null>

  /**
   * Same-file type declaration of every resolved type name.
   */
  typeReferences: Map<Node, Node>

  /**
   * Binding of every binding identifier and resolved name.
   */
  bindings: Map<Node, Binding>

  /**
   * Type names to resolve after the walk.
   */
  typeNames: PendingTypeName[]

  /**
   * Writes of identifiers, resolved after the walk.
   */
  writes: PendingWrite[]

  /**
   * Names that no declaration of the program binds.
   */
  unresolved: Set<Node>

  /**
   * Names that TypeScript may resolve to a member of a namespace or enum.
   */
  ambiguous: Set<Node>

  /**
   * Names to resolve after the walk.
   */
  names: PendingName[]

  /**
   * Whether the program has a direct `eval` call, a `with` statement or a
   * namespace that is not ambient.
   */
  opaque: boolean
}

/**
 * Region of the file in which declared names are visible.
 */
interface Scope {
  /**
   * Parameters of the function whose body the scope is, or null for any other
   * scope; a body `var` named like a parameter is the parameter.
   */
  parameters: Map<string, Binding> | null

  /**
   * Names declared in the scope.
   */
  declarations: Map<string, Binding>

  /**
   * Type aliases, interfaces, classes and enums declared in the scope; the
   * first declaration of a name wins.
   */
  types: Map<string, Node>

  /**
   * Whether `var` declarations below stop here: a function, the program, a
   * static block or a namespace body.
   */
  hoistsVariables: boolean

  /**
   * Enclosing scope, or null for the program.
   */
  parent: Scope | null

  /**
   * Node that owns the scope.
   */
  node: Node
}

/**
 * Namespace or enum as TypeScript merges it from the declarations of one name
 * in one scope, or of one name exported from the same namespace.
 */
interface MemberSymbol {
  /**
   * Namespaces and enums that the symbol exports, by name: those declared with
   * `export` in its bodies, every one in an ambient body, and the next name of
   * a dotted declaration.
   */
  members: Map<string, MemberSymbol>

  /**
   * Namespace and enum declarations whose body belongs to the symbol, in source
   * order.
   */
  declarations: MemberDeclaration[]

  /**
   * Names of the values that the bodies of the symbol export, read on first use
   * after the walk.
   */
  exports: Set<string> | null
}

/**
 * Identifier found during the walk that may refer to a declaration.
 */
interface PendingName {
  /**
   * Identifier to resolve.
   */
  identifier: JSXIdentifier | Identifier

  /**
   * Whether the identifier reads or writes the value; false for the name of a
   * `typeof x` type query, which is resolved but not counted as a use.
   */
  isReference: boolean

  /**
   * Scope the identifier sits in.
   */
  scope: Scope
}

/**
 * Namespace, module, global or enum declaration that owns a body, with the
 * namespaces and enums whose members the body sees.
 */
interface MemberOwner {
  /**
   * Declaration that owns the body.
   */
  declaration: MemberDeclaration

  /**
   * Namespaces that the dotted name of a namespace declaration declares,
   * innermost first, the one whose body this is first; the enum of an enum
   * declaration; none for a global or module declaration.
   */
  symbols: MemberSymbol[]
}

/**
 * Type signature, whose parameters TypeScript makes visible in its parameter
 * list and return type.
 */
type Signature = Extract<
  Node,
  {
    type:
      | 'TSConstructSignatureDeclaration'
      | 'TSCallSignatureDeclaration'
      | 'TSMethodSignature'
      | 'TSConstructorType'
      | 'TSIndexSignature'
      | 'TSFunctionType'
  }
>

/**
 * What a declaration gives every name it declares.
 */
interface BindingSource {
  /**
   * How the names are declared.
   */
  kind: Binding['kind']

  /**
   * Node that declares the names.
   */
  declaration: Node

  /**
   * Scope that receives the names.
   */
  scope: Scope
}

/**
 * What the children of a node see.
 */
interface NodeContext {
  /**
   * Whether identifiers below are types or names, never references.
   */
  holdsNoValues: boolean

  /**
   * Scope the children live in.
   */
  scope: Scope
}

/**
 * Identifier that an assignment, an update or a loop head writes.
 */
interface PendingWrite {
  /**
   * Written identifier.
   */
  identifier: Identifier

  /**
   * Whole write expression, or the `left` of a loop head.
   */
  write: Node
}

/**
 * Name of a type reference found during the walk.
 */
interface PendingTypeName {
  /**
   * Identifier to resolve.
   */
  identifier: Identifier

  /**
   * Scope the type reference sits in.
   */
  scope: Scope
}

/**
 * Declaration whose body TypeScript searches for members of the declaration
 * before the scopes around it.
 */
type MemberDeclaration =
  TSModuleDeclaration | TSGlobalDeclaration | TSEnumDeclaration

/**
 * Identifier node of oxc, whatever role it plays.
 */
type Identifier = Extract<Node, { type: 'Identifier' }>

/**
 * Child keys that hold only TypeScript types.
 */
let typeKeys = new Set<string | null>([
  'superTypeArguments',
  'typeParameters',
  'typeAnnotation',
  'typeArguments',
  'returnType',
  'implements',
])

/**
 * Statements that export names other than those of a declaration, besides
 * `export {…}`.
 */
let exportStatements = new Set<string>([
  'ExportDefaultDeclaration',
  'ExportAllDeclaration',
  'TSExportAssignment',
])

/**
 * Functions and type signatures, which open a scope for their parameters.
 */
let parameterOwners = new Set<string>([
  'TSConstructSignatureDeclaration',
  'TSEmptyBodyFunctionExpression',
  'TSCallSignatureDeclaration',
  'ArrowFunctionExpression',
  'FunctionDeclaration',
  'FunctionExpression',
  'TSMethodSignature',
  'TSConstructorType',
  'TSDeclareFunction',
  'TSFunctionType',
])

/**
 * Node types whose identifiers are types or names, never references.
 */
let noValueTypes = new Set<string>([
  'TSNamespaceExportDeclaration',
  'TSImportEqualsDeclaration',
  'TSInterfaceDeclaration',
  'TSTypeAliasDeclaration',
  'ExportAllDeclaration',
  'ImportDeclaration',
  'TSIndexSignature',
])

/**
 * Resolves the names of a file in one walk over the whole program, type
 * positions and ambient declarations included. Declarations are collected
 * before references are resolved, so `var` and function declarations are
 * hoisted, and `let`, `const` and `class` bind in their whole block.
 *
 * @param program - Root of the file.
 * @returns Bindings with their references and writes, the names that no
 *   declaration binds, the names that TypeScript may resolve to a namespace or
 *   enum member or to an ambient namespace, which the analysis does not follow,
 *   the same-file declarations of type names, the owners of type parameters and
 *   whether a direct `eval` call, a `with` statement or a namespace that is not
 *   ambient makes the program opaque.
 */
export function analyzeScopes(program: Program): ScopeAnalysis {
  let analysis: Analysis = {
    typeReferences: new Map(),
    functionBodies: new Set(),
    typeParameters: new Map(),
    ambientBodies: new Set(),
    memberOwners: new Map(),
    localSymbols: new Map(),
    unresolved: new Set(),
    ambiguous: new Set(),
    contexts: new Map(),
    bindings: new Map(),
    opaque: false,
    typeNames: [],
    writes: [],
    names: [],
  }
  let programContext: NodeContext = {
    scope: createScope(program, null, true),
    holdsNoValues: false,
  }
  walkTree(program, (node, slot) => {
    let outer = slot.parent ? getChildContext(slot, analysis) : programContext
    analysis.contexts.set(node, {
      holdsNoValues: outer.holdsNoValues || holdsNoValues(node, slot),
      scope: enterScope(node, outer.scope, analysis),
    })
    recordDeclarations(node, outer.scope, analysis)
    recordMemberSymbol(node, slot, analysis)
    recordTypes(node, slot, analysis)
    recordWrites(node, analysis)
    recordOpacity(node, outer.scope, analysis)
    if (node.type === 'Identifier') {
      recordName(node, slot, analysis)
    } else if (node.type === 'JSXIdentifier' && isTagReference(node, slot)) {
      analysis.names.push({
        scope: outer.scope,
        isReference: true,
        identifier: node,
      })
    }
    return true
  })

  for (let { isReference, identifier, scope } of analysis.names) {
    let binding = resolveName(scope, identifier.name)
    if (mayNameMember(scope, identifier.name, analysis)) {
      analysis.ambiguous.add(identifier)
    }
    if (binding) {
      analysis.bindings.set(identifier, binding)
      if (isReference) {
        binding.references.push(identifier)
      }
    } else {
      analysis.unresolved.add(identifier)
    }
  }
  for (let { identifier, scope } of analysis.typeNames) {
    let declaration = resolveType(scope, identifier.name)
    if (declaration) {
      analysis.typeReferences.set(identifier, declaration)
    }
  }
  for (let { identifier, write } of analysis.writes) {
    let binding = analysis.bindings.get(identifier)
    if (binding && binding.writes.at(-1) !== write) {
      binding.writes.push(write)
    }
  }

  return {
    typeReferences: analysis.typeReferences,
    typeParameters: analysis.typeParameters,
    unresolved: analysis.unresolved,
    ambiguous: analysis.ambiguous,
    bindings: analysis.bindings,
    opaque: analysis.opaque,
  }
}

/**
 * Declares the names of declarations that open no scope of their own:
 * variables, imports, enums and namespaces without `declare`, by the first name
 * of a dotted one.
 *
 * @param node - Node being entered.
 * @param scope - Scope the node sits in.
 * @param analysis - Collections of the walk.
 */
function recordDeclarations(
  node: Node,
  scope: Scope,
  analysis: Analysis,
): void {
  switch (node.type) {
    case 'TSImportEqualsDeclaration':
      if (node.importKind === 'value') {
        declareNames(
          node.id,
          { declaration: node, kind: 'import', scope },
          analysis,
        )
      }
      break
    case 'VariableDeclaration': {
      let kind = node.kind === 'await using' ? 'using' : node.kind
      let target = kind === 'var' ? findHoistingScope(scope) : scope
      for (let declarator of node.declarations) {
        declareNames(
          declarator.id,
          { declaration: declarator, scope: target, kind },
          analysis,
        )
      }
      break
    }
    case 'TSModuleDeclaration':
      if (!node.declare && !node.global && node.id.type !== 'Literal') {
        declareNames(
          readFirstIdentifier(node.id),
          { kind: 'namespace', declaration: node, scope },
          analysis,
        )
      }
      break
    case 'ImportDeclaration':
      if (node.importKind !== 'type') {
        for (let specifier of node.specifiers) {
          if (
            specifier.type !== 'ImportSpecifier' ||
            specifier.importKind !== 'type'
          ) {
            declareNames(
              specifier.local,
              { declaration: specifier, kind: 'import', scope },
              analysis,
            )
          }
        }
      }
      break
    case 'TSEnumDeclaration':
      declareNames(
        node.id,
        { declaration: node, kind: 'enum', scope },
        analysis,
      )
      break
    default:
      break
  }
}

/**
 * Creates the scopes a node opens and declares the names that belong to them: a
 * function's own name and parameters, a class name and a catch parameter.
 *
 * @param node - Node being entered.
 * @param outer - Scope the node sits in.
 * @param analysis - Collections of the walk.
 * @returns The scope the children of the node live in.
 */
function enterScope(node: Node, outer: Scope, analysis: Analysis): Scope {
  switch (node.type) {
    case 'TSConstructSignatureDeclaration':
    case 'TSCallSignatureDeclaration':
    case 'TSMethodSignature':
    case 'TSConstructorType':
    case 'TSIndexSignature':
    case 'TSFunctionType':
      return enterSignature(node, outer, analysis)
    case 'TSEmptyBodyFunctionExpression':
    case 'ArrowFunctionExpression':
    case 'FunctionDeclaration':
    case 'FunctionExpression':
    case 'TSDeclareFunction':
      return enterFunction(node, outer, analysis)
    case 'ClassDeclaration':
      if (node.id) {
        declareNames(
          node.id,
          { declaration: node, kind: 'class', scope: outer },
          analysis,
        )
      }
      return outer
    case 'SwitchStatement':
    case 'ForOfStatement':
    case 'ForInStatement':
    case 'ForStatement':
      return createScope(node, outer, false)
    case 'ClassExpression':
      return enterNamedScope(node, outer, analysis)
    case 'BlockStatement':
      return analysis.functionBodies.has(node) ?
          enterFunctionBody(outer)
        : createScope(node, outer, false)
    case 'TSModuleBlock':
    case 'StaticBlock':
      return createScope(node, outer, true)
    case 'CatchClause': {
      let scope = createScope(node, outer, false)
      if (node.param) {
        declareNames(
          node.param,
          { declaration: node, kind: 'catch', scope },
          analysis,
        )
      }
      return scope
    }
    case 'TSEnumBody':
      return createScope(node, outer, false)
    default:
      return outer
  }
}

/**
 * Records same-file type declarations in the scope they sit in, the names of
 * type references and the owners of type parameters.
 *
 * @param node - Node being entered.
 * @param slot - Raw slot of the node; its parent gives the scope the node sits
 *   in.
 * @param analysis - Collections of the walk.
 */
function recordTypes(node: Node, slot: NodeSlot, analysis: Analysis): void {
  switch (node.type) {
    case 'TSTypeParameterDeclaration':
      for (let parameter of node.params) {
        let owners = analysis.typeParameters.get(parameter.name.name) ?? []
        owners.push(slot.parent!)
        analysis.typeParameters.set(parameter.name.name, owners)
      }
      break
    case 'TSTypeAliasDeclaration':
    case 'TSInterfaceDeclaration':
    case 'TSEnumDeclaration':
      addTypeDeclaration(
        node.id.name,
        node,
        getChildContext(slot, analysis).scope,
      )
      break
    case 'TSInterfaceHeritage':
      if (node.expression.type === 'Identifier') {
        analysis.typeNames.push({
          scope: getChildContext(slot, analysis).scope,
          identifier: node.expression,
        })
      }
      break
    case 'ClassDeclaration':
      if (node.id) {
        addTypeDeclaration(
          node.id.name,
          node,
          getChildContext(slot, analysis).scope,
        )
      }
      break
    case 'TSTypeReference':
      if (node.typeName.type === 'Identifier') {
        analysis.typeNames.push({
          scope: getChildContext(slot, analysis).scope,
          identifier: node.typeName,
        })
      }
      break
    default:
      break
  }
}

/**
 * Records a namespace, module, global or enum declaration as the owner of its
 * body, and adds it to the namespace or enum of its name, as TypeScript merges
 * them: among the members of the namespace around it when the declaration is
 * exported from that namespace, with `export` or by an ambient body that
 * implies it (see `impliesExports`), or else among the local namespaces and
 * enums of its scope. Each name after the first of a dotted name is a member of
 * the one before. A global or module declaration adds to none: declarations in
 * other files may extend it.
 *
 * @param node - Node being entered.
 * @param slot - Raw slot of the node.
 * @param analysis - Collections of the walk.
 */
function recordMemberSymbol(
  node: Node,
  slot: NodeSlot,
  analysis: Analysis,
): void {
  if (
    node.type !== 'TSModuleDeclaration' &&
    node.type !== 'TSEnumDeclaration'
  ) {
    return
  }
  if (
    node.type === 'TSModuleDeclaration' &&
    (node.global || node.id.type === 'Literal')
  ) {
    analysis.memberOwners.set(node.body, { declaration: node, symbols: [] })
    return
  }
  let { scope } = getChildContext(slot, analysis)
  let outer = analysis.memberOwners.get(scope.node)?.symbols[0]
  let exported =
    slot.parent!.type === 'ExportNamedDeclaration' ||
    impliesExports(scope.node, analysis)
  let first =
    outer && exported ? outer.members : getLocalSymbols(scope, analysis)
  let symbols: MemberSymbol[] = []
  for (let name of readDeclaredNames(node.id)) {
    let members = symbols[0]?.members ?? first
    let symbol = members.get(name) ?? {
      members: new Map<string, MemberSymbol>(),
      declarations: [],
      exports: null,
    }
    members.set(name, symbol)
    symbols.unshift(symbol)
  }
  symbols[0]!.declarations.push(node)
  analysis.memberOwners.set(node.body, { declaration: node, symbols })
}

/**
 * Reads the names of the values that the bodies of a namespace export, once:
 * the namespaces and enums among its members, the variables, functions, classes
 * and `import x = …` aliases that a body declares with `export`, and the names
 * of its `export {…}` statements that may name a value (see `exportsValue`). An
 * ambient body that implies `export` (see `impliesExports`) exports its
 * declarations without it, aliases excepted. Interfaces and type aliases name
 * no value, so they never hide one.
 *
 * @param symbol - Namespace, merged from its declarations.
 * @param analysis - Collections of the walk.
 * @returns Names of the exported values.
 */
function readExports(symbol: MemberSymbol, analysis: Analysis): Set<string> {
  if (!symbol.exports) {
    let names = new Set(symbol.members.keys())
    for (let declaration of symbol.declarations) {
      if (declaration.type === 'TSModuleDeclaration') {
        let implied = impliesExports(declaration.body!, analysis)
        let { scope } = analysis.contexts.get(declaration.body!)!
        for (let statement of declaration.body!.body) {
          if (statement.type === 'ExportNamedDeclaration') {
            addValueNames(names, statement.declaration)
            for (let specifier of statement.specifiers) {
              if (exportsValue(statement, specifier, scope)) {
                names.add(readExportName(specifier.exported))
              }
            }
          } else if (
            implied &&
            statement.type !== 'TSImportEqualsDeclaration'
          ) {
            addValueNames(names, statement)
          }
        }
      }
    }
    symbol.exports = names
  }
  return symbol.exports
}

/**
 * Lists the identifiers that a binding pattern or an assignment target binds or
 * writes. Member expressions write no name and are left out.
 *
 * @param pattern - Identifier, pattern, parameter property or wrapped target.
 * @returns The identifiers, in no particular order.
 */
function collectTargetNames(pattern: Node): Identifier[] {
  let names: Identifier[] = []
  let stack: Node[] = [pattern]
  let pending = stack.pop()
  while (pending) {
    let current = unwrapExpression(pending)
    switch (current.type) {
      case 'TSParameterProperty':
        stack.push(current.parameter)
        break
      case 'AssignmentPattern':
        stack.push(current.left)
        break
      case 'ObjectPattern':
        stack.push(...current.properties)
        break
      case 'ArrayPattern':
        for (let element of current.elements) {
          if (element) {
            stack.push(element)
          }
        }
        break
      case 'RestElement':
        stack.push(current.argument)
        break
      case 'Identifier':
        names.push(current)
        break
      case 'Property':
        stack.push(current.value)
        break
      default:
        break
    }
    pending = stack.pop()
  }
  return names
}

/**
 * Declares every identifier of a binding pattern in a scope. A name that the
 * scope already declares keeps its first binding, and a `var` named like a
 * parameter of the function is the parameter; the identifier maps to it.
 *
 * @param pattern - Identifier or destructuring pattern.
 * @param source - Kind, declaration node and scope of the names.
 * @param analysis - Collections of the walk.
 */
function declareNames(
  pattern: Node,
  source: BindingSource,
  analysis: Analysis,
): void {
  let { declarations, parameters } = source.scope
  for (let identifier of collectTargetNames(pattern)) {
    if (identifier.name !== 'this') {
      let binding = declarations.get(identifier.name)
      if (!binding && source.kind === 'var') {
        binding = parameters?.get(identifier.name)
      }
      if (!binding) {
        binding = {
          declaration: source.declaration,
          scope: source.scope.node,
          kind: source.kind,
          references: [],
          identifier,
          writes: [],
        }
        declarations.set(identifier.name, binding)
      }
      analysis.bindings.set(identifier, binding)
    }
  }
}

/**
 * Opens the scope of a function and declares its name and parameters. A named
 * function expression gets an extra scope for its own name. The body opens its
 * own scope below, so parameter expressions never see the body's declarations.
 *
 * @param node - Function being entered.
 * @param outer - Scope the function sits in.
 * @param analysis - Collections of the walk.
 * @returns The scope of the parameters, and of an expression body.
 */
function enterFunction(
  node: ArrowFunctionExpression | FunctionNode,
  outer: Scope,
  analysis: Analysis,
): Scope {
  let enclosing = outer
  if (node.type === 'FunctionExpression') {
    enclosing = enterNamedScope(node, outer, analysis)
  } else if (node.type !== 'ArrowFunctionExpression' && node.id) {
    declareNames(
      node.id,
      { declaration: node, kind: 'function', scope: outer },
      analysis,
    )
  }
  let scope = createScope(node, enclosing, true)
  for (let parameter of node.params) {
    declareNames(
      parameter,
      { declaration: parameter, kind: 'parameter', scope },
      analysis,
    )
  }
  analysis.functionBodies.add(node.body)
  return scope
}

/**
 * Adds the names of the values that a declaration statement declares:
 * variables, a function, a class or an `import x = …` alias. An anonymous
 * class, which oxc accepts after `export`, adds none.
 *
 * @param names - Set to add the names to.
 * @param declaration - Declaration statement, or null for none.
 */
function addValueNames(names: Set<string>, declaration: Node | null): void {
  switch (declaration?.type) {
    case 'TSImportEqualsDeclaration':
    case 'FunctionDeclaration':
    case 'TSDeclareFunction':
    case 'ClassDeclaration':
      if (declaration.id) {
        names.add(declaration.id.name)
      }
      break
    case 'VariableDeclaration':
      for (let declarator of declaration.declarations) {
        for (let identifier of collectTargetNames(declarator.id)) {
          names.add(identifier.name)
        }
      }
      break
    default:
      break
  }
}

/**
 * Records the code that hides uses of names from the analysis: a `with`
 * statement, a call that may be a direct `eval`, and a namespace that is not
 * ambient. A call is direct when its callee is the name `eval` and the name
 * holds the built-in `eval` when the code runs, whatever declaration binds it:
 * code that is not strict may give a parameter or a variable that name. An
 * optional call of `eval` is never direct. TypeScript resolves bare names
 * across the bodies of a namespace and may drop a namespace that emits no code,
 * which the analysis does not follow. A namespace, module or global declaration
 * is ambient when it has `declare` or sits in the body of an ambient one, and
 * its body runs no code. A module with a quoted name is always one of these, as
 * oxc rejects it anywhere else.
 *
 * @param node - Node being entered.
 * @param scope - Scope the node sits in.
 * @param analysis - Collections of the walk.
 */
function recordOpacity(node: Node, scope: Scope, analysis: Analysis): void {
  if (node.type === 'WithStatement') {
    analysis.opaque = true
  } else if (node.type === 'TSModuleDeclaration') {
    if (node.declare || analysis.ambientBodies.has(scope.node)) {
      analysis.ambientBodies.add(node.body)
    } else {
      analysis.opaque = true
    }
  } else if (node.type === 'CallExpression' && !node.optional) {
    let callee = unwrapExpression(node.callee)
    if (callee.type === 'Identifier' && callee.name === 'eval') {
      analysis.opaque = true
    }
  }
}

/**
 * Tells whether a namespace, module, global or enum declaration may give a name
 * that its body does not declare a member to refer to.
 *
 * @param owner - Declaration that owns the body, with the namespaces or the
 *   enum whose members the body sees.
 * @param name - Name used in the body.
 * @param analysis - Collections of the walk.
 * @returns True for a member of any declaration of the enum, for a value that a
 *   declaration of the namespace, or of a namespace its dotted name holds,
 *   exports, and for any name in a global or module declaration.
 */
function givesMember(
  owner: MemberOwner,
  name: string,
  analysis: Analysis,
): boolean {
  let { declaration, symbols } = owner
  if (declaration.type === 'TSEnumDeclaration') {
    return symbols[0]!.declarations.some(
      other =>
        other.type === 'TSEnumDeclaration' &&
        other.body.members.some(member => readMemberName(member) === name),
    )
  }
  return (
    declaration.global ||
    declaration.id.type === 'Literal' ||
    symbols.some(symbol => readExports(symbol, analysis).has(name))
  )
}

/**
 * Queues an identifier for resolution unless it declares a name or is a name
 * that never refers to a value.
 *
 * @param identifier - Identifier being entered.
 * @param slot - Raw slot of the identifier.
 * @param analysis - Collections of the walk.
 */
function recordName(
  identifier: Identifier,
  slot: NodeSlot,
  analysis: Analysis,
): void {
  if (
    analysis.bindings.has(identifier) ||
    identifier.name === 'this' ||
    isNameSlot(slot)
  ) {
    return
  }
  let { holdsNoValues: isTypeOrName, scope } =
    analysis.contexts.get(identifier)!
  if (slot.key === 'exprName') {
    analysis.names.push({ isReference: false, identifier, scope })
  } else if (!isTypeOrName) {
    analysis.names.push({ isReference: true, identifier, scope })
  }
}

/**
 * Records the identifiers that an assignment, an update or a loop head that
 * declares nothing writes.
 *
 * @param node - Node being entered.
 * @param analysis - Collections of the walk.
 */
function recordWrites(node: Node, analysis: Analysis): void {
  switch (node.type) {
    case 'AssignmentExpression':
      addWrites(node.left, node, analysis)
      break
    case 'UpdateExpression':
      addWrites(node.argument, node, analysis)
      break
    case 'ForOfStatement':
    case 'ForInStatement':
      if (node.left.type !== 'VariableDeclaration') {
        addWrites(node.left, node.left, analysis)
      }
      break
    default:
      break
  }
}

/**
 * Tells whether a name of an `export {…}` statement may name a value. Like
 * TypeScript, it looks the local name up from the body outward: a type-only
 * name, after `export type` or `type`, names none, and neither does a name
 * whose nearest declaration is a type alias or an interface. A name that the
 * file does not declare may be a global value.
 *
 * @param statement - Statement with the export list.
 * @param specifier - One name of the list.
 * @param scope - Scope of the body that holds the statement.
 * @returns Whether the exported name may name a value.
 */
function exportsValue(
  statement: ExportNamedDeclaration,
  specifier: ExportSpecifier,
  scope: Scope,
): boolean {
  if (statement.exportKind === 'type' || specifier.exportKind === 'type') {
    return false
  }
  let name = readExportName(specifier.local)
  let current: Scope | null = scope
  while (current && !current.declarations.has(name)) {
    if (current.types.has(name)) {
      return false
    }
    current = current.parent
  }
  return true
}

/**
 * Creates the scope of a type signature and declares its parameters there:
 * TypeScript makes them visible in the parameter list and the return type, so a
 * `typeof` query in either refers to them.
 *
 * @param signature - Function or constructor type, or call, construct, index or
 *   method signature.
 * @param outer - Scope the signature sits in.
 * @param analysis - Collections of the walk.
 * @returns The scope of the parameters.
 */
function enterSignature(
  signature: Signature,
  outer: Scope,
  analysis: Analysis,
): Scope {
  let scope = createScope(signature, outer, false)
  let parameters =
    signature.type === 'TSIndexSignature' ?
      signature.parameters
    : signature.params
  for (let parameter of parameters) {
    declareNames(
      parameter,
      { declaration: parameter, kind: 'parameter', scope },
      analysis,
    )
  }
  return scope
}

/**
 * Tells whether TypeScript may resolve a name to a namespace or enum member, or
 * to a namespace, that the analysis does not follow. Before the scopes around
 * the body of a namespace, TypeScript looks a name up among the exports of
 * every declaration of the namespace, and of the namespaces that its dotted
 * name declares; before the scopes around the body of an enum, among the
 * members of every declaration of the enum. A global or module declaration may
 * merge with declarations in other files; other declarations in other files,
 * such as a module augmentation of an exported namespace, are not seen. A
 * `declare namespace` declares no name for the analysis, as it runs no code,
 * but TypeScript resolves the name to it.
 *
 * @param scope - Scope the name is used in.
 * @param name - Name to look up.
 * @param analysis - Collections of the walk.
 * @returns True when the lookup passes, before a scope that declares the name,
 *   a scope with a `declare namespace` of that name, or the body of a
 *   namespace, global or module declaration or enum that may give the name a
 *   member (see `givesMember`).
 */
function mayNameMember(
  scope: Scope,
  name: string,
  analysis: Analysis,
): boolean {
  let current: Scope | null = scope
  while (current && !current.declarations.has(name)) {
    let owner = analysis.memberOwners.get(current.node)
    if (
      (owner && givesMember(owner, name, analysis)) ||
      analysis.localSymbols.get(current)?.has(name)
    ) {
      return true
    }
    current = current.parent
  }
  return false
}

/**
 * Finds what a child sees of its parent's context. The discriminant of a
 * `switch` is evaluated before the case block exists, so it lives in the scope
 * around the statement, not in the scope of its cases. The type parameters of a
 * function or type signature live outside the scope of its parameters:
 * TypeScript never resolves a name in them to a parameter.
 *
 * @param slot - Raw slot of a node that has a parent.
 * @param analysis - Collections of the walk.
 * @returns Scope and name context that the child lives in.
 */
function getChildContext(slot: NodeSlot, analysis: Analysis): NodeContext {
  let parent = slot.parent!
  let context = analysis.contexts.get(parent)!
  let outside =
    (parent.type === 'SwitchStatement' && slot.key === 'discriminant') ||
    (slot.key === 'typeParameters' && parameterOwners.has(parent.type))
  return outside ? { ...context, scope: context.scope.parent! } : context
}

/**
 * Opens the scope in which a named function or class expression sees its own
 * name.
 *
 * @param node - Function or class expression being entered.
 * @param outer - Scope the expression sits in.
 * @param analysis - Collections of the walk.
 * @returns The scope with the name, or `outer` for an anonymous expression.
 */
function enterNamedScope(
  node: FunctionNode | Class,
  outer: Scope,
  analysis: Analysis,
): Scope {
  if (!node.id) {
    return outer
  }
  let scope = createScope(node, outer, false)
  declareNames(
    node.id,
    {
      kind: node.type === 'ClassExpression' ? 'class' : 'function',
      declaration: node,
      scope,
    },
    analysis,
  )
  return scope
}

/**
 * Only component tags read a value (see `isIntrinsicTag`). A dotted tag reads
 * its root even if it starts with a lowercase letter, as in `<ui.Panel />`,
 * unless the root is `this`, as in `<this.Panel />`, which names no binding.
 *
 * @param identifier - A name in JSX.
 * @param slot - Raw slot of the name.
 * @returns Whether to look up the name in the enclosing scopes.
 */
function isTagReference(identifier: JSXIdentifier, slot: NodeSlot): boolean {
  let parent = slot.parent!
  if (parent.type === 'JSXMemberExpression') {
    return slot.key === 'object' && identifier.name !== 'this'
  }
  return (
    (parent.type === 'JSXOpeningElement' ||
      parent.type === 'JSXClosingElement') &&
    !isIntrinsicTag(identifier)
  )
}

/**
 * Tells whether the identifiers under a node are types or names only: type
 * keys, type-only declarations, module metadata and namespace names.
 *
 * @param node - Node being entered.
 * @param slot - Raw slot of the node.
 * @returns Whether no identifier under the node is a reference.
 */
function holdsNoValues(node: Node, slot: NodeSlot): boolean {
  if (typeKeys.has(slot.key) || noValueTypes.has(node.type)) {
    return true
  }
  if (node.type === 'ExportNamedDeclaration') {
    return node.source !== null
  }
  return slot.key === 'id' && slot.parent!.type === 'TSModuleDeclaration'
}

/**
 * Finds the same-file type declaration a type name refers to from a scope,
 * walking outward.
 *
 * @param scope - Scope the type reference sits in.
 * @param name - Type name to look up.
 * @returns The first declaration of the name, or undefined for a type declared
 *   elsewhere.
 */
function resolveType(scope: Scope, name: string): undefined | Node {
  let current: Scope | null = scope
  while (current) {
    let declaration = current.types.get(name)
    if (declaration) {
      return declaration
    }
    current = current.parent
  }
  return undefined
}

/**
 * Finds the declaration a name refers to from a scope, walking outward.
 *
 * @param scope - Scope the name is used in.
 * @param name - Name to look up.
 * @returns The first binding of the name, or undefined for a global.
 */
function resolveName(scope: Scope, name: string): undefined | Binding {
  let current: Scope | null = scope
  while (current) {
    let binding = current.declarations.get(name)
    if (binding) {
      return binding
    }
    current = current.parent
  }
  return undefined
}

/**
 * Reads the name of an enum member, given by an identifier, a string or, in
 * brackets, a template without substitutions.
 *
 * @param member - Member of an enum.
 * @returns The name of the member, or null for a template whose text is not
 *   valid.
 */
function readMemberName(member: TSEnumMember): string | null {
  let { id } = member
  switch (id.type) {
    case 'Identifier':
      return id.name
    case 'Literal':
      return id.value
    default:
      return id.quasis[0]!.value.cooked
  }
}

/**
 * Finds the namespaces and enums that no namespace exports in a scope, creating
 * the map on first use.
 *
 * @param scope - Scope the declarations sit in.
 * @param analysis - Collections of the walk.
 * @returns The namespaces and enums of the scope by name.
 */
function getLocalSymbols(
  scope: Scope,
  analysis: Analysis,
): Map<string, MemberSymbol> {
  let symbols =
    analysis.localSymbols.get(scope) ?? new Map<string, MemberSymbol>()
  analysis.localSymbols.set(scope, symbols)
  return symbols
}

/**
 * Creates an empty scope.
 *
 * @param node - Node that owns the scope.
 * @param parent - Enclosing scope, or null for the program.
 * @param hoistsVariables - Whether `var` declarations stop at the scope.
 * @returns The new scope.
 */
function createScope(
  node: Node,
  parent: Scope | null,
  hoistsVariables: boolean,
): Scope {
  return {
    declarations: new Map(),
    types: new Map(),
    parameters: null,
    hoistsVariables,
    parent,
    node,
  }
}

/**
 * Tells whether a statement exports names of its own rather than its
 * declaration: `export {…}`, `export *`, `export =` or `export default`.
 *
 * @param statement - Statement of a body.
 * @returns Whether the statement is one of these.
 */
function isExportStatement(statement: Node): boolean {
  return statement.type === 'ExportNamedDeclaration' ?
      statement.declaration === null
    : exportStatements.has(statement.type)
}

/**
 * Reads the names that the identifier or dotted name of a namespace or enum
 * declaration declares, outermost first: `namespace A.B` declares `A` and `B`
 * inside it.
 *
 * @param name - Identifier or dotted name of the declaration.
 * @returns The declared names, outermost first.
 */
function readDeclaredNames(name: Node): string[] {
  return name.type === 'TSQualifiedName' ?
      [...readDeclaredNames(name.left), name.right.name]
    : [(name as Identifier).name]
}

/**
 * Finds the identifier of the outermost name of a namespace declaration: `A` of
 * `namespace A.B`, which declares `A` in its scope as `namespace A` does.
 *
 * @param name - Identifier or dotted name of the declaration.
 * @returns The first identifier of the name.
 */
function readFirstIdentifier(name: Node): Identifier {
  let current = name
  while (current.type === 'TSQualifiedName') {
    current = current.left
  }
  return current as Identifier
}

/**
 * Queues the identifiers of an assignment target as writes.
 *
 * @param target - Written target.
 * @param write - Node recorded as the write.
 * @param analysis - Collections of the walk.
 */
function addWrites(target: Node, write: Node, analysis: Analysis): void {
  for (let identifier of collectTargetNames(target)) {
    analysis.writes.push({ identifier, write })
  }
}

/**
 * Tells whether the declarations of a body are exported without `export`: as in
 * TypeScript, those of an ambient body are, unless it has an `export {…}`,
 * `export *`, `export =` or `export default` statement.
 *
 * @param body - Node of a scope: a namespace body or any other.
 * @param analysis - Collections of the walk.
 * @returns Whether the body implies `export`.
 */
function impliesExports(body: Node, analysis: Analysis): boolean {
  return (
    analysis.ambientBodies.has(body) &&
    !(body as TSModuleBlock).body.some(isExportStatement)
  )
}

/**
 * Opens the scope of a function body. It belongs to the function, like the
 * scope of the parameters it sits in, and receives the body's `var`
 * declarations.
 *
 * @param parameters - Scope of the function's parameters.
 * @returns The scope of the body.
 */
function enterFunctionBody(parameters: Scope): Scope {
  let scope = createScope(parameters.node, parameters, true)
  scope.parameters = parameters.declarations
  return scope
}

/**
 * Tells whether an identifier slot holds a name that never refers to a
 * declaration: a name that is never a value, or an exported name.
 *
 * @param slot - Raw slot of an identifier.
 * @returns Whether the identifier is a name.
 */
function isNameSlot(slot: NodeSlot): boolean {
  return (
    isNamePosition(slot) ||
    (slot.parent?.type === 'ExportSpecifier' && slot.key === 'exported')
  )
}

/**
 * Finds the scope that receives a `var` declaration.
 *
 * @param scope - Scope the declaration sits in.
 * @returns The nearest function, program, static block or namespace body scope.
 */
function findHoistingScope(scope: Scope): Scope {
  let current = scope
  while (!current.hoistsVariables) {
    current = current.parent!
  }
  return current
}

/**
 * Records a same-file type declaration in its scope unless the scope already
 * declares the name.
 *
 * @param name - Declared type name.
 * @param node - Type alias, interface, class or enum that declares it.
 * @param scope - Scope the declaration sits in.
 */
function addTypeDeclaration(name: string, node: Node, scope: Scope): void {
  if (!scope.types.has(name)) {
    scope.types.set(name, node)
  }
}

/**
 * Reads a name of an import or export list, which may be a string.
 *
 * @param name - Identifier or string of the list.
 * @returns The text of the identifier or the value of the string.
 */
function readExportName(name: ModuleExportName): string {
  return name.type === 'Literal' ? name.value : name.name
}
