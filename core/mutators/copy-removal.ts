import type {
  BindingIdentifier,
  CallExpression,
  TSType,
  Node,
} from 'oxc-parser'

import type { MutatorContext } from '../../types/mutator/mutator-context'
import type { Replacement } from '../../types/mutator/replacement'
import type { CoreNote } from '../../types/mutant/core-note'
import type { Mutator } from '../../types/mutator/mutator'
import type { Binding } from '../../types/syntax/binding'

import { isGlobalIdentifier } from './shared/is-global-identifier'
import { getAssertedType } from '../hints/get-asserted-type'
import { getCallTarget } from './shared/get-call-target'
import { getTypeView } from './shared/get-type-view'
import { isFunction } from '../syntax/is-function'

/**
 * A copy operation with the value it copies.
 */
interface Copy {
  /**
   * Copy operation. Only structuredClone isolates nested properties.
   */
  kind: 'object' | 'array' | 'clone'

  /**
   * Original value.
   */
  input: Node
}

/**
 * Methods that write into their array receiver.
 */
let writes = new Set([
  'copyWithin',
  'reverse',
  'unshift',
  'splice',
  'shift',
  'fill',
  'push',
  'sort',
  'pop',
])

/**
 * Methods whose result is a new array that nothing else holds: the changed,
 * mapped, filtered, joined and flattened copies of an array, and the parts of a
 * split string. `slice` is left out, as `slice` of a Node.js Buffer shares its
 * memory.
 */
let freshMethods = new Set([
  'toReversed',
  'toSpliced',
  'toSorted',
  'flatMap',
  'concat',
  'filter',
  'split',
  'flat',
  'with',
  'map',
])

/**
 * Calls of globals whose result is a new array that nothing else holds:
 * listings of the keys and values of an object, new arrays, a parsed JSON text
 * and a deep copy.
 */
let freshArrayCalls = new Set([
  'Object.getOwnPropertyNames',
  'structuredClone',
  'Object.entries',
  'Object.values',
  'Object.keys',
  'JSON.parse',
  'Array.from',
  'Array.of',
])

/**
 * Calls of globals whose result is a new object that nothing else holds: an
 * object built from entries, a parsed JSON text and a deep copy.
 */
let freshObjectCalls = new Set([
  'Object.fromEntries',
  'structuredClone',
  'JSON.parse',
])

/**
 * Methods whose result is an iterator or a list of DOM nodes rather than an
 * array, whatever their arguments.
 */
let listMethods = new Set([
  'getElementsByClassName',
  'getElementsByTagNameNS',
  'getElementsByTagName',
  'getElementsByName',
  'querySelectorAll',
  'matchAll',
])

/**
 * Methods whose result is an iterator when they take no arguments, as those of
 * arrays, maps, sets and `URLSearchParams` do. `Object.keys(o)` and its
 * siblings take the object.
 */
let iteratorMethods = new Set(['entries', 'values', 'keys'])

/**
 * Global types whose values TypeScript does not let code write to as arrays:
 * readonly arrays, and the iterable and array-like types of the standard
 * library and the DOM.
 */
let readOnlyTypes = new Set([
  'HTMLCollectionOf',
  'IterableIterator',
  'HTMLCollection',
  'ReadonlyArray',
  'NodeListOf',
  'ArrayLike',
  'Iterable',
  'NodeList',
  'Readonly',
])

/**
 * What a skip says the original is when the type hints rule out the kind that a
 * copy operation takes.
 */
let otherKinds: Record<Copy['kind'], string> = {
  clone: 'neither an object nor an array',
  object: 'not an object',
  array: 'not an array',
}

/**
 * Changes a defensive copy into a write on the original value: `toSorted` and
 * `toReversed` become `sort` and `reverse`, an array copy (`[...xs]` or
 * `Array.from(xs)`) or a `structuredClone` call becomes its argument, and an
 * object spread followed by fields (`{ ...o, k }`) becomes `Object.assign(o, {
 * k })`. Simply returning a copy or reading it is not enough: a check that the
 * input did not change would also pass if the whole statement were removed, so
 * an array copy or a clone, or the local name that keeps it, must be written to
 * as well. The object change writes the name `Object`, so it is made only where
 * that name surely refers to the global (see `isGlobalName`): never in a Vue,
 * Svelte or Astro component, whose other script blocks may declare it, and
 * never on the operand of `as const`, which TypeScript accepts only on
 * literals. A change is skipped when the original is a value that nothing else
 * holds (see `isFresh`) or when its type makes the change noise (see
 * `getTypeSkip`).
 */
export let copyRemoval: Mutator = {
  create(context) {
    let { sourceCode, syntax } = context
    return {
      CallExpression(call) {
        let { callee } = call
        if (
          callee.type === 'MemberExpression' &&
          !callee.computed &&
          callee.property.type === 'Identifier'
        ) {
          let { property, object } = callee
          if (property.name === 'toSorted' || property.name === 'toReversed') {
            let target = getCallTarget(call, context)
            let text = sourceCode.editText(target, [
              {
                text: property.name === 'toSorted' ? 'sort' : 'reverse',
                start: property.start,
                end: property.end,
              },
            ])
            return replace(
              { node: target, text },
              { input: object, kind: 'array' },
              context,
            )
          }
          if (
            property.name === 'from' &&
            isGlobalIdentifier(object, 'Array', context)
          ) {
            return removeCall(call, context)
          }
        }
        if (isGlobalIdentifier(callee, 'structuredClone', context)) {
          return removeCall(call, context, true)
        }
        return []
      },
      ObjectExpression(node) {
        let [first, ...fields] = node.properties
        if (
          first?.type !== 'SpreadElement' ||
          fields.length === 0 ||
          fields.some(
            field =>
              field.type !== 'Property' ||
              field.kind !== 'init' ||
              field.method,
          ) ||
          !syntax.isGlobalName('Object') ||
          isConstOperand(node, context)
        ) {
          return []
        }
        let source = sourceCode.getText(first.argument)
        let changes = sourceCode.removeListElement(node, 0)
        let text = `Object.assign(${source}, ${changes})`
        return replace(
          { node, text },
          { input: first.argument, kind: 'object' },
          context,
        )
      },
      ArrayExpression(node) {
        let [spread] = node.elements
        if (node.elements.length !== 1 || spread?.type !== 'SpreadElement') {
          return []
        }
        return removeCopy(
          node,
          { input: spread.argument, kind: 'array' },
          context,
        )
      },
    }
  },
  meta: {
    description:
      'Changes an input array or object in place instead of updating a copy.',
    url: 'https://mootant.org/mutators/copy-removal',
    countsForSolitary: false,
  },
}

/**
 * Decides whether the type of the original makes a change noise: the type hints
 * say the original is not of the kind the copy takes, so the copy is a
 * conversion; the original of an object spread may be nullish, which
 * `Object.assign` throws on; or the original of an array copy is an iterator or
 * an array-like object (see `isArrayLike`) or has a declared type that allows
 * no writes (see `isReadOnlyInput`).
 *
 * @param copy - Original expression and copy operation.
 * @param context - Mutator context of the file.
 * @returns Rule and reason of the skip, or null when the type allows the
 *   change.
 */
function getTypeSkip(copy: Copy, context: MutatorContext): CoreNote | null {
  let { input, kind } = copy
  let { knownKinds, kinds } = context.hints.getType(input)
  if (
    kinds?.every(
      type =>
        type !== kind &&
        (kind !== 'clone' || (type !== 'object' && type !== 'array')),
    )
  ) {
    return {
      reason: `the type hints say the original is ${otherKinds[kind]}`,
      rule: 'receiver-type',
    }
  }
  if (kind === 'object') {
    let nullish = (kinds ?? knownKinds ?? []).some(
      type => type === 'null' || type === 'undefined',
    )
    return nullish ?
        {
          reason:
            'the type hints say the original may be nullish, which a spread allows but Object.assign rejects',
          rule: 'receiver-type',
        }
      : null
  }
  if (kind === 'clone') {
    return null
  }
  if (isArrayLike(input, context)) {
    return {
      reason:
        'the original is an iterator or an array-like object, not an array',
      rule: 'receiver-type',
    }
  }
  if (isReadOnlyInput(input, context)) {
    return {
      reason:
        'the declared type of the original does not allow writes, so it does not type-check',
      rule: 'receiver-type',
    }
  }
  return null
}

/**
 * Recognizes a value that nothing else holds and that a copy of the kind takes,
 * directly or through a local name used only by the copy: an object literal, an
 * array literal without holes (`toSorted` and `toReversed` fill holes, `sort`
 * and `reverse` keep them), a rest parameter, a call of an array method that
 * returns a new array (see `freshMethods`), `slice` on a receiver that the type
 * hints make an array, and a call of a global that builds a new value, such as
 * `Object.keys`, `Array.from`, `JSON.parse` or `structuredClone`. Method names
 * are a guess: any object may define a method of the same name. A name declared
 * outside the runtime tree, such as by a `declare` statement, is not local.
 *
 * @param input - Original value.
 * @param kind - Copy operation, which tells whether an array or an object is
 *   copied.
 * @param context - Mutator context of the file.
 * @returns Whether the input appears unshared.
 */
function isFresh(
  input: Node,
  kind: 'object' | 'array',
  context: MutatorContext,
): boolean {
  let { sourceCode, syntax } = context
  let value = syntax.unwrapExpression(input)
  if (value.type === 'Identifier') {
    let binding = sourceCode.getBinding(value)
    let source = binding ? getSource(binding) : null
    if (
      !binding ||
      !source ||
      binding.writes.length > 0 ||
      binding.references.length !== 1 ||
      !syntax.isRuntimeNode(binding.declaration)
    ) {
      return false
    }
    let scope = getExecutionScope(value, context)
    if (!scope || scope !== getExecutionScope(binding.declaration, context)) {
      return false
    }
    if (source.type === 'RestElement') {
      return kind === 'array'
    }
    value = syntax.unwrapExpression(source)
  }
  if (value.type === 'ChainExpression') {
    value = value.expression
  }
  switch (value.type) {
    case 'ObjectExpression':
      return kind === 'object'
    case 'ArrayExpression':
      return kind === 'array' && !value.elements.includes(null)
    case 'CallExpression':
      return isFreshCall(value, kind, context)
    default:
      return false
  }
}

/**
 * Requires a write through the copy itself or a local name that keeps it. Every
 * reference of the name counts, wherever it stands: a function declared before
 * the copy may run after it, and a write evaluated inside the initializer would
 * throw before the copy exists.
 *
 * @param node - Copy expression.
 * @param copy - Original expression with its copy operation.
 * @param context - Mutator context of the file.
 * @returns The replacement, or none without a write.
 */
function removeCopy(
  node: Node,
  copy: Copy,
  context: MutatorContext,
): Replacement[] {
  let { input } = copy
  let deep = copy.kind === 'clone'
  let { sourceCode, syntax } = context
  let { parent } = syntax.getContextSlot(node)
  if (
    parent?.type === 'VariableDeclarator' &&
    parent.id.type === 'Identifier'
  ) {
    let binding = sourceCode.getBinding(parent.id)!
    /**
     * An export specifier, such as `export { copy }`, refers to the name from
     * outside the runtime tree, where no write can stand.
     */
    if (
      binding.writes.length > 0 ||
      binding.references.every(
        reference =>
          !syntax.isRuntimeNode(reference) ||
          !isWritten(reference, context, deep),
      )
    ) {
      return []
    }
  } else if (!isWritten(node, context, deep)) {
    return []
  }
  let text = sourceCode.getText(input)
  if (
    input.type !== 'Identifier' &&
    input.type !== 'MemberExpression' &&
    input.type !== 'CallExpression'
  ) {
    text = `(${text})`
  }
  return replace({ node, text }, copy, context)
}

/**
 * Follows the receiver of a mutating call or the object of a property write.
 * Binding.writes records assignments to a name, not writes to its properties.
 *
 * @param node - Copy or reference to a local copy.
 * @param context - Mutator context of the file.
 * @param deep - Whether to follow a longer chain of property accesses.
 * @returns Whether this use changes the copy.
 */
function isWritten(
  node: Node,
  context: MutatorContext,
  deep: boolean,
): boolean {
  let { syntax } = context
  let slot = syntax.getContextSlot(node)
  while (slot.key === 'object' && slot.parent?.type === 'MemberExpression') {
    let member = slot.parent
    slot = syntax.getContextSlot(member)
    let { parent, key } = slot
    if (!deep || parent?.type !== 'MemberExpression') {
      return (
        parent?.type === 'UpdateExpression' ||
        (parent?.type === 'CallExpression' &&
          key === 'callee' &&
          !member.computed &&
          writes.has(member.property.name)) ||
        (parent?.type === 'AssignmentExpression' && key === 'left') ||
        (parent?.type === 'UnaryExpression' && parent.operator === 'delete')
      )
    }
  }
  return false
}

/**
 * Finds the nearest function, loop or instance field that can evaluate a node
 * more than once. A loop initializer or iterable runs once for the entire loop.
 * A single reference in the body can reuse the same array on every iteration.
 *
 * @param node - Declaration or use of a local value.
 * @param context - Mutator context of the file.
 * @returns The enclosing construct, or null at the top level.
 */
function getExecutionScope(node: Node, context: MutatorContext): Node | null {
  let { sourceCode } = context
  let slot = sourceCode.getSlot(node)
  while (slot.parent) {
    let { parent, key } = slot
    if (
      isFunction(parent) ||
      parent.type === 'WhileStatement' ||
      parent.type === 'DoWhileStatement' ||
      (key !== 'init' && parent.type === 'ForStatement') ||
      (key !== 'right' &&
        (parent.type === 'ForOfStatement' ||
          parent.type === 'ForInStatement')) ||
      (key === 'value' &&
        (parent.type === 'PropertyDefinition' ||
          parent.type === 'AccessorProperty') &&
        !parent.static)
    ) {
      return parent
    }
    slot = sourceCode.getSlot(parent)
  }
  return null
}

/**
 * Tells whether the syntax of a value shows an iterator or an array-like object
 * rather than an array: the global `arguments`, the `childNodes` of a DOM node,
 * or a call of a method that returns one (see `listMethods` and
 * `iteratorMethods`). The names are a guess: any object may define a method or
 * a property of the same name. `children` is left out, as trees of plain data
 * often keep their children in arrays.
 *
 * @param node - Original of an array copy.
 * @param context - Mutator context of the file.
 * @returns Whether the value is not an array.
 */
function isArrayLike(node: Node, context: MutatorContext): boolean {
  let value = context.syntax.unwrapExpression(node)
  if (value.type === 'ChainExpression') {
    value = value.expression
  }
  switch (value.type) {
    case 'MemberExpression':
      return !value.computed && value.property.name === 'childNodes'
    case 'CallExpression': {
      let { callee } = value
      if (callee.type !== 'MemberExpression' || callee.computed) {
        return false
      }
      let { name } = callee.property
      return (
        listMethods.has(name) ||
        (iteratorMethods.has(name) && value.arguments.length === 0)
      )
    }
    default:
      return isGlobalIdentifier(value, 'arguments', context)
  }
}

/**
 * Tells whether a call returns a new value that nothing else holds and that a
 * copy of the kind takes (see `isFresh`).
 *
 * @param call - Call expression.
 * @param kind - Copy operation, which tells whether an array or an object is
 *   copied.
 * @param context - Mutator context of the file.
 * @returns Whether the result of the call is fresh.
 */
function isFreshCall(
  call: CallExpression,
  kind: 'object' | 'array',
  context: MutatorContext,
): boolean {
  let { callee } = call
  let path = getGlobalPath(callee, context)
  if (path !== null) {
    let calls = kind === 'array' ? freshArrayCalls : freshObjectCalls
    if (calls.has(path)) {
      return true
    }
  }
  if (
    kind !== 'array' ||
    callee.type !== 'MemberExpression' ||
    callee.computed ||
    callee.property.type !== 'Identifier'
  ) {
    return false
  }
  let { name } = callee.property
  return (
    freshMethods.has(name) ||
    (name === 'slice' &&
      getTypeView(context.hints.getType(callee.object)).type === 'array')
  )
}

/**
 * Tells whether a type allows no writes to an array: a type operator, which
 * makes a `readonly` array or tuple, or with `keyof` and `unique symbol` no
 * array at all, a global type of `readOnlyTypes`, or a union with such a
 * member, whose other members do not lend it the methods that write.
 *
 * @param type - Declared type.
 * @param context - Mutator context of the file.
 * @returns Whether TypeScript rejects writes to a value of the type.
 */
function isReadOnlyType(type: TSType, context: MutatorContext): boolean {
  let current = type
  while (current.type === 'TSParenthesizedType') {
    current = current.typeAnnotation
  }
  switch (current.type) {
    case 'TSTypeReference':
      return (
        current.typeName.type === 'Identifier' &&
        readOnlyTypes.has(current.typeName.name) &&
        context.syntax.isGlobalTypeName(current.typeName)
      )
    case 'TSTypeOperator':
      return true
    case 'TSUnionType':
      return current.types.some(member => isReadOnlyType(member, context))
    default:
      return false
  }
}

/**
 * Finds the type that a name is declared with: the annotation of the identifier
 * that declares it or of its rest element, or else the type assertion of the
 * initializer of a variable declared on its own.
 *
 * @param binding - Declared name.
 * @returns The declared type, `const` for an `as const` initializer, or null.
 */
function getDeclaredType(binding: Binding): 'const' | TSType | null {
  let { declaration, identifier } = binding
  if (declaration.type === 'RestElement') {
    return declaration.argument === identifier ?
        (declaration.typeAnnotation?.typeAnnotation ?? null)
      : null
  }
  let annotation = (identifier as BindingIdentifier).typeAnnotation
  if (annotation) {
    return annotation.typeAnnotation
  }
  return (
      declaration.type === 'VariableDeclarator' &&
        declaration.id === identifier &&
        declaration.init
    ) ?
      getAssertion(declaration.init)
    : null
}

/**
 * Keeps a change in a position that can hold it, and skips it when the type of
 * the original makes it noise (see `getTypeSkip`) or when the original is a
 * fresh value (see `isFresh`): mutating a fresh literal or an unshared mapping
 * result has no caller to observe the extra side effect. A fresh shallow copy,
 * such as the result of `filter`, still shares its elements with its source, so
 * the removal of a `structuredClone` is never skipped as fresh.
 *
 * @param change - Proposed change.
 * @param copy - Original expression and copy operation.
 * @param context - Mutator context of the file.
 * @returns The change, with a skip when one applies, or none.
 */
function replace(
  change: Replacement,
  copy: Copy,
  context: MutatorContext,
): Replacement[] {
  if (!context.syntax.isValuePosition(change.node)) {
    return []
  }
  let { input, kind } = copy
  let skip = getTypeSkip(copy, context)
  if (!skip && kind !== 'clone' && isFresh(input, kind, context)) {
    skip = {
      reason: 'the original is a fresh value with no other readers',
      rule: 'fresh-copy',
    }
  }
  return [skip ? { ...change, skip } : change]
}

/**
 * Finds what gives a local name its only value: the initializer of a `const` or
 * `let` declared on its own, or the rest element of a rest parameter, which
 * holds a new array on each call.
 *
 * @param binding - Declared name.
 * @returns The initializer or the rest element, or null for any other name.
 */
function getSource(binding: Binding): Node | null {
  let { declaration, identifier, kind } = binding
  if (kind === 'parameter') {
    return (
        declaration.type === 'RestElement' &&
          declaration.argument === identifier
      ) ?
        declaration
      : null
  }
  return (
      (kind === 'const' || kind === 'let') &&
        declaration.type === 'VariableDeclarator' &&
        declaration.id === identifier
    ) ?
      declaration.init
    : null
}

/**
 * Names the global function or static method that a callee reads.
 *
 * @param callee - Callee of a call.
 * @param context - Mutator context of the file.
 * @returns A name such as `structuredClone` or `Object.keys`, or null when the
 *   callee is not a global or a non-computed member of one.
 */
function getGlobalPath(callee: Node, context: MutatorContext): string | null {
  if (callee.type === 'Identifier') {
    return isGlobalIdentifier(callee, callee.name, context) ? callee.name : null
  }
  if (
    callee.type === 'MemberExpression' &&
    !callee.computed &&
    callee.object.type === 'Identifier' &&
    isGlobalIdentifier(callee.object, callee.object.name, context)
  ) {
    return `${callee.object.name}.${callee.property.name}`
  }
  return null
}

/**
 * Finds the outermost type assertion of an expression, through parentheses, `!`
 * and `satisfies`, which keep the type.
 *
 * @param node - Expression.
 * @returns The asserted type, `const` for `as const`, or null without an
 *   assertion.
 */
function getAssertion(node: Node): 'const' | TSType | null {
  let current = node
  while (
    current.type === 'ParenthesizedExpression' ||
    current.type === 'TSSatisfiesExpression' ||
    current.type === 'TSNonNullExpression'
  ) {
    current = current.expression
  }
  return (
      current.type === 'TSAsExpression' || current.type === 'TSTypeAssertion'
    ) ?
      (getAssertedType(current) ?? 'const')
    : null
}

/**
 * Tells whether TypeScript declares the original of an array copy as a value
 * that code may not write to: its outermost type assertion, or else the
 * annotation of the name it reads or the assertion of that name's initializer,
 * is `as const`, a `readonly` array or tuple type, or one of `readOnlyTypes`,
 * or a union with such a member. A name declared by destructuring, a member
 * such as `props.items` and a type alias are not followed.
 *
 * @param input - Original of an array copy.
 * @param context - Mutator context of the file.
 * @returns Whether TypeScript rejects writes to the original.
 */
function isReadOnlyInput(input: Node, context: MutatorContext): boolean {
  let { sourceCode, syntax } = context
  let declared = getAssertion(input)
  if (!declared) {
    let binding = sourceCode.getBinding(syntax.unwrapExpression(input))
    declared = binding ? getDeclaredType(binding) : null
  }
  return (
    declared === 'const' ||
    (declared !== null && isReadOnlyType(declared, context))
  )
}

/**
 * Leaves a mapping function or a transfer list intact.
 *
 * @param call - Array.from or structuredClone call.
 * @param context - Mutator context of the file.
 * @param deep - Whether the call copies nested objects as well.
 * @returns Replacements for a single, positional argument.
 */
function removeCall(
  call: CallExpression,
  context: MutatorContext,
  deep = false,
): Replacement[] {
  let [input] = call.arguments
  if (call.arguments.length !== 1 || input!.type === 'SpreadElement') {
    return []
  }
  return removeCopy(
    call,
    { kind: deep ? 'clone' : 'array', input: input! },
    context,
  )
}

/**
 * Tells whether an expression is the operand of `as const` or `<const>`, which
 * TypeScript accepts only on literals, so a call cannot replace it.
 *
 * @param node - Expression.
 * @param context - Mutator context of the file.
 * @returns Whether the expression is asserted `as const`.
 */
function isConstOperand(node: Node, context: MutatorContext): boolean {
  let { parent } = context.sourceCode.getSlot(node)
  return (
    (parent?.type === 'TSAsExpression' || parent?.type === 'TSTypeAssertion') &&
    getAssertedType(parent) === null
  )
}
