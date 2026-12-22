import type {
  IdentifierReference,
  JSXMemberExpression,
  JSXElementName,
  CallExpression,
  Program,
  Node,
} from 'oxc-parser'

import type { CompilerPin } from '../../types/syntax/compiler-pin'
import type { SourceRange } from '../../types/source/source-range'
import type { SourceCode } from '../../types/source/source-code'
import type { TreeIndex } from '../../types/syntax/tree-index'

import { getComponentFramework } from '../parser/get-component-framework'
import { getEnclosingFunction } from './get-enclosing-function'
import { unwrapExpression } from '../tree/unwrap-expression'
import { getContextSlot } from '../tree/get-context-slot'
import { isVueMacroCall } from './is-vue-macro-call'
import { isIntrinsicTag } from './is-intrinsic-tag'
import { getMemberRoot } from './get-member-root'
import { getRawSlot } from '../tree/get-raw-slot'
import { readRunePath } from './read-rune-path'
import { isRuneCall } from './is-rune-call'
import { getSlot } from '../tree/get-slot'

/**
 * Svelte component or Svelte module, whose runes the compiler checks:
 * `.svelte`, or a `.js` or `.ts` file with a `.svelte.` infix, such as
 * `store.svelte.ts` or `store.svelte.test.js`, as the Svelte Vite plugin
 * matches modules.
 */
const SVELTE_FILE_PATTERN = /\.svelte(?:(?:\.[^./\\]+)*\.[jt]s)?$/u

/**
 * Module of a build-time macro, which a compiler plugin reads as written where
 * the code uses it: `fbt`, or a module whose name ends in `.macro` or `/macro`,
 * also with a `.js` or `.cjs` extension, as `babel-plugin-macros` matches its
 * modules, such as `twin.macro` or `./tw.macro.js`, and so do the macro modules
 * of translation libraries.
 */
const MACRO_SOURCE = /^fbt$|[./]macro(?:\.c?js)?$/u

/**
 * Name that a program imports from the module of a build-time macro.
 */
interface MacroImport {
  /**
   * Import specifier that declares the name.
   */
  specifier: Node

  /**
   * Module of the import, such as `fbt`.
   */
  source: string
}

/**
 * Callee paths of the Svelte runes that the compiler accepts only as a
 * statement of their own (`$inspect` also with its `with`), and checks how many
 * arguments they have.
 */
let statementRunePaths = new Set(['$effect.pre', '$inspect', '$effect'])

/**
 * Callee paths of the Svelte runes, initializers aside, that the compiler
 * accepts in any expression but checks how many arguments they have.
 */
let countedRunePaths = new Set([
  '$state.snapshot',
  '$effect.root',
  '$state.eager',
])

/**
 * Names that start the path of a Svelte rune, which the compiler requires to be
 * called, by themselves or through the names of their members
 * (`rune_missing_parentheses`).
 */
let runeNames = new Set([
  '$bindable',
  '$derived',
  '$inspect',
  '$effect',
  '$props',
  '$state',
  '$host',
])

/**
 * Finds the code of a program that its framework compiler reads where it
 * stands. In a Svelte file every rune call in an initializer position is
 * pinned: within the initializer, or within the constructor body for a `this`
 * field assigned in a constructor, since the compiler accepts such a field only
 * at the top level of the constructor. A call of a rune that must stand as a
 * statement of its own, such as `$effect(fn)`, and the `with` of a `$inspect`
 * call, even in parentheses, are pinned within themselves and the wrappers
 * around them against a change hosted as an expression, which would wrap them
 * in the switch; the statement around may still change as a whole. A call of a
 * rune that the compiler only checks by its number of arguments, such as
 * `$state.snapshot(value)`, is pinned within itself against the removal of an
 * argument. A `$inspect.trace` call is pinned within the body of its function,
 * since it must stay the first statement there. The name at the root of a rune
 * call, such as `$state` in `$state.snapshot(value)`, is pinned within the
 * parentheses and types around it, since the compiler requires it to be called.
 * A call of a name that is declared, in the program or by a block of a template
 * around it, is no rune (see `createDeclarationCheck`). In a Vue component
 * every compiler macro call is pinned within its top-level statement, and so is
 * a static model name of `defineModel`, which the compiler reads as written. In
 * any program that imports a build-time macro (see `MACRO_SOURCE`), the JSX
 * element, call or tagged template whose tag, callee or the root of either
 * refers to a name of that import, such as `<Trans>`, `fbt(…)` or a tagged
 * template of `t`, is pinned all through (see `CompilerPin.inside`): the macro
 * reads it, and all that is inside it, as written. A name that another
 * declaration shadows there, such as a parameter `t`, is no macro, as the scope
 * analysis tells. A built-in tag, such as `<fbt>`, refers to no declaration, so
 * its name alone decides. Other programs have no pins; a program without such
 * an import costs one look at its top-level statements.
 *
 * @param tree - Runtime tree of the program.
 * @param file - Path of the file, whose extension tells the framework.
 * @param names - What the names of the program refer to.
 * @param names.isDeclared - Tells whether the compiler reads a name as
 *   declared.
 * @param names.sourceCode - Source code of the program, which tells the
 *   declaration a name refers to.
 * @returns Pins in tree order.
 */
export function findCompilerPins(
  tree: TreeIndex,
  file: string,
  names: {
    sourceCode: Pick<SourceCode, 'getBinding'>
    isDeclared(node: Node): boolean
  },
): CompilerPin[] {
  let { sourceCode, isDeclared } = names
  let svelte = SVELTE_FILE_PATTERN.test(file)
  let vue = getComponentFramework(file) === 'vue'
  let macros = findMacroImports(tree.order[0] as Program)
  let pins: CompilerPin[] = []
  if (!svelte && !vue && macros.size === 0) {
    return pins
  }
  for (let node of tree.order) {
    if (macros.size > 0) {
      pins.push(...getMacroPins(node, macros, sourceCode))
    }
    if (
      svelte &&
      node.type === 'CallExpression' &&
      isRuneCall(tree, node, isDeclared)
    ) {
      pins.push({
        reason:
          'it would move a Svelte rune call out of the place the compiler accepts it in',
        region: getRuneRegion(tree, node),
        start: node.start,
        end: node.end,
      })
    }
    if (svelte && node.type === 'CallExpression') {
      pins.push(
        ...getCheckedRunePins(tree, node, isDeclared),
        ...getTracePins(tree, node, isDeclared),
        ...getRuneNamePins(node, isDeclared),
      )
    }
    if (vue && isVueMacroCall(node)) {
      pins.push(
        {
          reason:
            'it would move a Vue compiler macro out of the top level of the script, where the compiler reads it',
          region: getTopLevelStatement(tree, node),
          start: node.start,
          end: node.end,
        },
        ...getMacroArgumentPins(node),
      )
    }
  }
  return pins
}

/**
 * Pins the parts of the arguments of a Vue compiler macro that the compiler
 * reads as written.
 *
 * @param call - Call of a compiler macro.
 * @returns Pins of the model name or of the props declaration, if any.
 */
function getMacroArgumentPins(call: CallExpression): CompilerPin[] {
  let pins: CompilerPin[] = []
  let [argument] = call.arguments
  if (argument === undefined || argument.type === 'SpreadElement') {
    return pins
  }
  let value = unwrapExpression(argument)
  let { name } = call.callee as IdentifierReference
  if (
    name === 'defineModel' &&
    ((value.type === 'Literal' && typeof value.value === 'string') ||
      (value.type === 'TemplateLiteral' && value.expressions.length === 0))
  ) {
    pins.push(
      createPin(
        value,
        argument,
        'the Vue compiler reads the model name of defineModel as written, so the code that switches mutants on would rename the model',
      ),
    )
  }
  if (
    name === 'defineProps' &&
    (value.type === 'ArrayExpression' || value.type === 'ObjectExpression')
  ) {
    let reason =
      'the Vue compiler reads the props that defineProps declares as written, so the code that switches mutants on would hide them from it'
    pins.push(createPin(value, argument, reason))
    if (value.type === 'ArrayExpression') {
      for (let element of value.elements) {
        if (element !== null) {
          pins.push(createPin(unwrapExpression(element), element, reason))
        }
      }
    }
  }
  return pins
}

/**
 * Pins a call of a rune that the Svelte compiler checks as written,
 * initializers aside: a rune that must stand as a statement of its own (see
 * `statementRunePaths`), or the `with` of a `$inspect` call, which the compiler
 * reads through parentheses and types around the call, within the call and the
 * wrappers around it, against a change hosted as an expression, and a rune that
 * the compiler only checks by its number of arguments (see `countedRunePaths`)
 * within the call against the removal of an argument.
 *
 * @param tree - Runtime tree of the program.
 * @param call - Call of the runtime tree.
 * @param isDeclared - Tells whether the compiler reads a name as declared.
 * @returns Pin of the call, if it calls such a rune.
 */
function getCheckedRunePins(
  tree: TreeIndex,
  call: CallExpression,
  isDeclared: (node: Node) => boolean,
): CompilerPin[] {
  let path = readRunePath(call, isDeclared)
  if (path !== null && countedRunePaths.has(path)) {
    return [
      {
        ...createPin(
          call,
          call,
          'it would change how many arguments a Svelte rune call has, which the compiler checks',
        ),
        only: 'argument',
      },
    ]
  }
  let callee = unwrapExpression(call.callee)
  let inspected =
    callee.type === 'MemberExpression' ? unwrapExpression(callee.object) : null
  let statement =
    path === null ?
      callee.type === 'MemberExpression' &&
      callee.property.type === 'Identifier' &&
      callee.property.name === 'with' &&
      inspected?.type === 'CallExpression' &&
      readRunePath(inspected, isDeclared) === '$inspect'
    : statementRunePaths.has(path)
  return statement ?
      [
        {
          ...createPin(
            call,
            getWrittenNode(tree, call),
            'it would move a Svelte rune call out of the statement the compiler accepts it as',
          ),
          only: 'expression',
        },
      ]
    : []
}

/**
 * Pins a JSX element, a call or a tagged template that uses a build-time macro
 * by its tag, its callee or the root of either, within itself and all that is
 * inside it. The root must refer to the import of the macro; a built-in tag,
 * which refers to no declaration, must only have its name.
 *
 * @param node - Node of the runtime tree.
 * @param macros - Import of each name the program imports from a macro module,
 *   by the name.
 * @param sourceCode - Source code of the program, which tells the declaration a
 *   name refers to.
 * @returns Pin of the node, if it uses such a name.
 */
function getMacroPins(
  node: Node,
  macros: ReadonlyMap<string, MacroImport>,
  sourceCode: Pick<SourceCode, 'getBinding'>,
): CompilerPin[] {
  let bound = true
  let root: Node
  switch (node.type) {
    case 'TaggedTemplateExpression':
      root = getMemberRoot(node.tag)
      break
    case 'CallExpression':
      root = getMemberRoot(node.callee)
      break
    case 'JSXElement':
      root = getTagRoot(node.openingElement.name)
      bound = !isIntrinsicTag(node.openingElement.name)
      break
    default:
      return []
  }
  let name =
    root.type === 'Identifier' || root.type === 'JSXIdentifier' ?
      root.name
    : null
  let macro = name === null ? undefined : macros.get(name)
  if (
    macro === undefined ||
    (bound && sourceCode.getBinding(root)?.declaration !== macro.specifier)
  ) {
    return []
  }
  return [
    {
      ...createPin(
        node,
        node,
        `the ${name} macro of ${macro.source} reads the code inside it as written, so the code that switches mutants on would change what the macro builds`,
      ),
      inside: true,
    },
  ]
}

/**
 * Pins the name at the root of a rune call, such as `$effect` in
 * `$effect.pre(fn)`, within the parentheses and types around it. The Svelte
 * compiler requires a rune name to be called (`rune_missing_parentheses`), and
 * a replacement of the name alone would move it into a branch of the mutant
 * switch, away from the call.
 *
 * @param call - Call of the runtime tree.
 * @param isDeclared - Tells whether the compiler reads a name as declared.
 * @returns Pin of the name, if the call calls a rune.
 */
function getRuneNamePins(
  call: CallExpression,
  isDeclared: (node: Node) => boolean,
): CompilerPin[] {
  if (readRunePath(call, isDeclared) === null) {
    return []
  }
  let written: Node = call.callee
  let name = unwrapExpression(written)
  while (name.type === 'MemberExpression' || name.type === 'ChainExpression') {
    written = name.type === 'ChainExpression' ? name.expression : name.object
    name = unwrapExpression(written)
  }
  if (name.type !== 'Identifier' || !runeNames.has(name.name)) {
    return []
  }
  return [
    createPin(
      name,
      written,
      'it would part the name of a Svelte rune from the call the compiler requires it in',
    ),
  ]
}

/**
 * Finds the names that a program imports from the modules of build-time macros
 * (see `MACRO_SOURCE`), type-only imports aside.
 *
 * @param program - Root of the program.
 * @returns Specifier and module of each such name, by the local name.
 */
function findMacroImports(program: Program): Map<string, MacroImport> {
  let names = new Map<string, MacroImport>()
  for (let statement of program.body) {
    if (
      statement.type === 'ImportDeclaration' &&
      statement.importKind !== 'type' &&
      MACRO_SOURCE.test(statement.source.value)
    ) {
      for (let specifier of statement.specifiers) {
        if (
          specifier.type !== 'ImportSpecifier' ||
          specifier.importKind !== 'type'
        ) {
          names.set(specifier.local.name, {
            source: statement.source.value,
            specifier,
          })
        }
      }
    }
  }
  return names
}

/**
 * Pins a `$inspect.trace` call inside a function within the body of the
 * function, since the Svelte compiler accepts it only as the first statement of
 * a function body (`inspect_trace_invalid_placement`).
 *
 * @param tree - Runtime tree of the program.
 * @param call - Call of the runtime tree.
 * @param isDeclared - Tells whether the compiler reads a name as declared.
 * @returns Pin of the call, if it traces a function.
 */
function getTracePins(
  tree: TreeIndex,
  call: CallExpression,
  isDeclared: (node: Node) => boolean,
): CompilerPin[] {
  if (readRunePath(call, isDeclared) !== '$inspect.trace') {
    return []
  }
  let enclosing = getEnclosingFunction(tree, call)
  if (enclosing === null) {
    return []
  }
  let { body } = enclosing as { body: Node }
  return [
    createPin(
      call,
      body,
      'it would move a Svelte $inspect.trace call from the start of its function body, where the compiler accepts it',
    ),
  ]
}

/**
 * Finds where wrapping a rune call moves it: the whole initializer, or the body
 * of the constructor for a `this` field assigned there.
 *
 * @param tree - Runtime tree of the program.
 * @param call - Rune call in an initializer position.
 * @returns Range of the region.
 */
function getRuneRegion(tree: TreeIndex, call: Node): SourceRange {
  let { parent } = getContextSlot(tree, call)
  if (parent!.type === 'AssignmentExpression') {
    let { body } = getEnclosingFunction(tree, parent) as { body: Node }
    return { start: body.start, end: body.end }
  }
  let { start, end } = getWrittenNode(tree, call)
  return { start, end }
}

/**
 * Finds the statement of the program body that holds a node.
 *
 * @param tree - Runtime tree of the program.
 * @param node - Node of the runtime tree.
 * @returns Range of the top-level statement.
 */
function getTopLevelStatement(tree: TreeIndex, node: Node): SourceRange {
  let current = node
  let { parent } = getSlot(tree, current)
  while (parent && parent.type !== 'Program') {
    current = parent
    ;({ parent } = getSlot(tree, current))
  }
  return { start: current.start, end: current.end }
}

/**
 * Finds a node as written: with the parentheses and TypeScript expression
 * wrappers around it, which the Svelte compiler drops before it reads the
 * code.
 *
 * @param tree - Runtime tree of the program.
 * @param node - Node of the runtime tree.
 * @returns The outermost wrapper around the node, or the node itself.
 */
function getWrittenNode(tree: TreeIndex, node: Node): Node {
  let { parent } = getContextSlot(tree, node)
  let written = node
  let slot = getRawSlot(tree, written)
  while (slot.parent !== parent) {
    written = slot.parent!
    slot = getRawSlot(tree, written)
  }
  return written
}

/**
 * Finds the root of a JSX tag: the tag itself, or the innermost object of a
 * member tag, such as `macros` in `macros.Trans`.
 *
 * @param name - Name of an opening tag.
 * @returns The root name, or the namespaced name of a namespaced tag.
 */
function getTagRoot(name: JSXElementName): Node {
  let current: JSXMemberExpression['object'] | JSXElementName = name
  while (current.type === 'JSXMemberExpression') {
    current = current.object
  }
  return current
}

/**
 * Creates a pin of a node within the node itself and its wrappers.
 *
 * @param node - Node the compiler reads.
 * @param region - Node with the wrappers around it.
 * @param reason - Why a replacement that covers it is skipped.
 * @returns Pin of the node.
 */
function createPin(node: Node, region: Node, reason: string): CompilerPin {
  return {
    region: { start: region.start, end: region.end },
    start: node.start,
    end: node.end,
    reason,
  }
}
