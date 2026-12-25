import type {
  BindingIdentifier,
  MemberExpression,
  CallExpression,
  NewExpression,
  TSType,
  Node,
} from 'oxc-parser'

import type { MutatorContext } from '../../types/mutator/mutator-context'
import type { Replacement } from '../../types/mutator/replacement'
import type { ValueClass } from '../../types/hints/value-class'
import type { NodeSlot } from '../../types/syntax/node-slot'
import type { CoreNote } from '../../types/mutant/core-note'
import type { Mutator } from '../../types/mutator/mutator'
import type { Binding } from '../../types/syntax/binding'

import { isGlobalIdentifier } from './shared/is-global-identifier'
import { getAssertedType } from '../hints/get-asserted-type'
import { getCallTarget } from './shared/get-call-target'
import { isValueClass } from '../hints/is-value-class'
import { getTypeView } from './shared/get-type-view'
import { isFunction } from '../syntax/is-function'

/**
 * A copy operation with the value it copies.
 */
interface Copy {
  /**
   * Copy operation: an object spread, an array copy, `structuredClone`, the
   * only one that isolates nested properties, or the constructor of a class
   * that copies a value of the class.
   */
  kind: ValueClass | 'object' | 'array' | 'clone'

  /**
   * Original value.
   */
  input: Node
}

/**
 * Methods that write into their receiver: an array, a date, a map or a set.
 */
let writes = new Set([
  'getOrInsertComputed',
  'setUTCMilliseconds',
  'setMilliseconds',
  'setUTCFullYear',
  'setUTCMinutes',
  'setUTCSeconds',
  'setFullYear',
  'setUTCHours',
  'setUTCMonth',
  'getOrInsert',
  'copyWithin',
  'setMinutes',
  'setSeconds',
  'setUTCDate',
  'setHours',
  'setMonth',
  'reverse',
  'setDate',
  'setTime',
  'setYear',
  'unshift',
  'delete',
  'splice',
  'clear',
  'shift',
  'fill',
  'push',
  'sort',
  'add',
  'pop',
  'set',
])

/**
 * Methods that add to the end or the start of an array.
 */
let arrayAdditions = new Set(['unshift', 'push'])

/**
 * Methods that add to a map or a set.
 */
let entryAdditions = new Set([
  'getOrInsertComputed',
  'getOrInsert',
  'add',
  'set',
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
let otherKinds: Record<Exclude<Copy['kind'], ValueClass>, string> = {
  clone: 'neither an object nor an array',
  object: 'not an object',
  array: 'not an array',
}

/**
 * Changes a defensive copy into a write on the original value: `toSorted` and
 * `toReversed` become `sort` and `reverse`, an array copy (`[...xs]` or
 * `Array.from(xs)`) or a `structuredClone` call becomes its argument, a copy of
 * a date, a map or a set (`new Date(d)`, `new Map(m)`, `new Set(s)`) becomes
 * the value it copies (see `getOriginal`), and an object spread followed by
 * fields (`{ ...o, k }`) becomes `Object.assign(o, { k })`. Simply returning a
 * copy or reading it is not enough: a check that the input did not change would
 * also pass if the whole statement were removed, so every copy but an object
 * spread, or the local name that keeps it, must be written to as well. The
 * object change writes the name `Object`, so it is made only where that name
 * surely refers to the global (see `isGlobalName`): never in a Vue, Svelte or
 * Astro component, whose other script blocks may declare it, and never on the
 * operand of `as const`, which TypeScript accepts only on literals. A change is
 * skipped when the original is a value that nothing else holds (see `isFresh`),
 * when its type makes the change noise (see `getTypeSkip`) or, while the preset
 * leaves out timeouts, when it may keep a loop running (see `growsLoop`).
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
            return removeCall(call, 'array', context)
          }
        }
        if (isGlobalIdentifier(callee, 'structuredClone', context)) {
          return removeCall(call, 'clone', context)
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
      NewExpression(node) {
        let { callee } = node
        return (
            callee.type === 'Identifier' &&
              isValueClass(callee.name) &&
              isGlobalIdentifier(callee, callee.name, context)
          ) ?
            removeCall(node, callee.name, context)
          : []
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
 * Recognizes a value that nothing else holds and that a copy of the kind takes,
 * directly or through a local name used only by the copy: an object literal, an
 * array literal without holes (`toSorted` and `toReversed` fill holes, `sort`
 * and `reverse` keep them), a rest parameter, a call of an array method that
 * returns a new array (see `freshMethods`), `slice` on a receiver that the type
 * hints make an array, a new date, map or set, and a call of a global that
 * builds a new value, such as `Object.keys`, `Array.from`, `JSON.parse` or
 * `structuredClone`. Method names are a guess: any object may define a method
 * of the same name. A name declared outside the runtime tree, such as by a
 * `declare` statement, is not local. The name of a date may have other readers
 * while none of them sees the writes to the copy (see `isReadBeforeWrites`). A
 * fresh shallow copy, such as the result of `filter`, still shares its elements
 * with its source, so nothing is fresh for `structuredClone`.
 *
 * @param copy - Original expression and copy operation.
 * @param uses - Uses of the copy in source order.
 * @param context - Mutator context of the file.
 * @returns Whether the original appears unshared.
 */
function isFresh(
  copy: Copy,
  uses: readonly Node[],
  context: MutatorContext,
): boolean {
  let { sourceCode, syntax } = context
  let { input, kind } = copy
  if (kind === 'clone') {
    return false
  }
  let value = syntax.unwrapExpression(input)
  if (value.type === 'Identifier') {
    let binding = sourceCode.getBinding(value)
    let source = binding ? getSource(binding) : null
    if (
      !binding ||
      !source ||
      binding.writes.length > 0 ||
      !syntax.isRuntimeNode(binding.declaration)
    ) {
      return false
    }
    let scope = getExecutionScope(value, context)
    if (
      !scope ||
      scope !== getExecutionScope(binding.declaration, context) ||
      binding.references.some(
        reference =>
          reference !== value &&
          (kind !== 'Date' ||
            !syntax.isRuntimeNode(reference) ||
            getExecutionScope(reference, context) !== scope ||
            !isReadBeforeWrites(reference, uses, context)),
      )
    ) {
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
    case 'NewExpression':
      return isGlobalIdentifier(value.callee, kind, context)
    default:
      return false
  }
}

/**
 * Decides whether the type of the original makes a change noise: the type hints
 * say the original is not of the kind the copy takes, so the copy is a
 * conversion; the original of an object spread may be nullish, which
 * `Object.assign` throws on; the original of `new Map` or `new Set` may be
 * nullish in TypeScript, which then rejects the write; or the original of an
 * array copy is an iterator or an array-like object (see `isArrayLike`) or has
 * a declared type that allows no writes (see `isReadOnlyInput`). In JavaScript
 * the type hints add `null` and `undefined` to every `let`, so a nullish map or
 * set does not count there. `Readonly` of a map, a set or a date does not count
 * either, as it leaves their methods.
 *
 * @param copy - Original expression and copy operation.
 * @param context - Mutator context of the file.
 * @returns Rule and reason of the skip, or null when the type allows the
 *   change.
 */
function getTypeSkip(copy: Copy, context: MutatorContext): CoreNote | null {
  let { input, kind } = copy
  let { knownKinds, kinds } = context.hints.getType(input)
  let nullish = (kinds ?? knownKinds ?? []).some(
    type => type === 'null' || type === 'undefined',
  )
  if (isValueClass(kind)) {
    return (
        nullish &&
          kind !== 'Date' &&
          context.sourceCode.language === 'typescript'
      ) ?
        {
          reason: `the type hints say the original may be nullish, which new ${kind} allows but a write does not`,
          rule: 'receiver-type',
        }
      : null
  }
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
 * Tells whether a use of the copy adds to it in a loop over the original: a
 * `for...of` over the original or its iterator, or a `forEach` of a map or a
 * set. Without the copy, such a loop goes over what it adds, while a `forEach`
 * of an array stops at the length that the array had at first.
 *
 * @param use - Use of the copy.
 * @param copy - Original expression and copy operation.
 * @param context - Mutator context of the file.
 * @returns Whether the loop may never end without the copy.
 */
function growsLoop(use: Node, copy: Copy, context: MutatorContext): boolean {
  let { sourceCode, syntax } = context
  let member = getWrittenMember(use, copy.kind, context)
  let original = syntax.getMemberPath(copy.input)
  if (!original || !member || member.computed) {
    return false
  }
  let { name } = member.property
  let addsEntry = entryAdditions.has(name)
  if (!addsEntry && !arrayAdditions.has(name)) {
    return false
  }
  let [, ...nested] = syntax.getMemberPath(member.object) ?? []
  let path = [...original, ...nested].join('.')
  return sourceCode.getAncestors(use).some(ancestor => {
    let iterated: Node | null = null
    if (ancestor.type === 'ForOfStatement') {
      let call = readMethodCall(ancestor.right, context)
      iterated =
        call && iteratorMethods.has(call.name) ? call.receiver : ancestor.right
    } else if (addsEntry) {
      let call = readMethodCall(ancestor, context)
      iterated = call?.name === 'forEach' ? call.receiver : null
    }
    return (
      iterated !== null && syntax.getMemberPath(iterated)?.join('.') === path
    )
  })
}

/**
 * Keeps a change in a position that can hold it, and skips it when the type of
 * the original makes it noise (see `getTypeSkip`), when the original is a fresh
 * value (see `isFresh`): mutating a fresh literal or an unshared mapping result
 * has no caller to observe the extra side effect, or when the preset leaves out
 * timeouts and a loop may go on forever without the copy (see `growsLoop`).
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
  let uses = getUses(change.node, context)
  let skip = getTypeSkip(copy, context)
  if (!skip && isFresh(copy, uses, context)) {
    skip = {
      reason: 'the original is a fresh value that nothing reads afterwards',
      rule: 'fresh-copy',
    }
  }
  if (
    !skip &&
    !context.settings.timeouts &&
    uses.some(use => growsLoop(use, copy, context))
  ) {
    skip = {
      reason:
        'a loop over the original adds to the copy, so it may keep the loop running forever',
      rule: 'loop-running',
    }
  }
  return [skip ? { ...change, skip } : change]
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
 * Finds the value that `new Date`, `new Map` or `new Set` copies: its argument
 * when the type hints make it a value of that class, since anything else, such
 * as a timestamp or an array, is converted. A date is also copied through its
 * time. In `date.getTime()` the method alone shows a date, which is a guess, as
 * any object may define a method of that name; `date.valueOf()` and `+date`
 * need the type hints.
 *
 * @param argument - Only argument of the constructor.
 * @param kind - Class of the constructor.
 * @param context - Mutator context of the file.
 * @returns The original, or null when the constructor may convert the argument.
 */
function getOriginal(
  argument: Node,
  kind: ValueClass,
  context: MutatorContext,
): Node | null {
  let { syntax, hints } = context
  let input = argument
  if (kind === 'Date') {
    let value = syntax.unwrapExpression(argument)
    let call = readMethodCall(argument, context)
    if (call?.name === 'getTime' && call.receiver.type !== 'Super') {
      return syntax.unwrapParentheses(call.receiver)
    }
    if (call?.name === 'valueOf') {
      input = call.receiver
    } else if (value.type === 'UnaryExpression' && value.operator === '+') {
      input = value.argument
    }
  }
  return hints.getType(input).className === kind ?
      syntax.unwrapParentheses(input)
    : null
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
  kind: Copy['kind'],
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
 * Tells whether a read of a fresh date comes before every write to the copy: it
 * calls a `get*` method before the first use of the copy or in the arguments of
 * the call that this use makes, as in `end.setDate(now.getDate() + 1)`. A
 * function that uses the copy may run at any time, so it rules the read out.
 *
 * @param read - Reference to the date, in the body that makes the copy.
 * @param uses - Uses of the copy in source order, one at least.
 * @param context - Mutator context of the file.
 * @returns Whether no write to the copy can change what the read gives.
 */
function isReadBeforeWrites(
  read: Node,
  uses: readonly Node[],
  context: MutatorContext,
): boolean {
  let { sourceCode, syntax } = context
  let owner = syntax.getEnclosingFunction(read)
  let first = uses[0]!
  let getter = readMethodCall(sourceCode.getAncestors(read).at(-2)!, context)
  let writer = sourceCode.getAncestors(first).at(-2)!
  let end =
    readMethodCall(writer, context)?.receiver === first ?
      writer.end
    : first.start
  return (
    getter?.receiver === read &&
    getter.name.startsWith('get') &&
    read.start < end &&
    uses.every(use => syntax.getEnclosingFunction(use) === owner)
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
  let { input, kind } = copy
  if (
    getUses(node, context).every(use => !getWrittenMember(use, kind, context))
  ) {
    return []
  }
  let text = context.sourceCode.getText(input)
  if (
    input.type !== 'Identifier' &&
    input.type !== 'ThisExpression' &&
    input.type !== 'MemberExpression' &&
    input.type !== 'CallExpression'
  ) {
    text = `(${text})`
  }
  return replace({ node, text }, copy, context)
}

/**
 * Reads a call of a method, through wrappers and optional chains.
 *
 * @param node - Expression or statement.
 * @param context - Mutator context of the file.
 * @returns Receiver and name of the method, or null for any other node.
 */
function readMethodCall(
  node: Node,
  context: MutatorContext,
): { receiver: Node; name: string } | null {
  let call = context.syntax.unwrapExpression(node)
  if (call.type === 'ChainExpression') {
    call = call.expression
  }
  if (
    call.type !== 'CallExpression' ||
    call.callee.type !== 'MemberExpression' ||
    call.callee.computed ||
    call.callee.property.type !== 'Identifier'
  ) {
    return null
  }
  return { name: call.callee.property.name, receiver: call.callee.object }
}

/**
 * Follows the receiver of a mutating call or the object of a property write.
 *
 * @param node - Copy or reference to a local copy.
 * @param kind - Copy operation. Only a write to a `structuredClone` may go
 *   through a longer chain of property accesses.
 * @param context - Mutator context of the file.
 * @returns The member that the write calls or changes, or null when this use
 *   does not change the copy.
 */
function getWrittenMember(
  node: Node,
  kind: Copy['kind'],
  context: MutatorContext,
): MemberExpression | null {
  let { syntax } = context
  let slot = syntax.getContextSlot(node)
  while (slot.key === 'object' && slot.parent?.type === 'MemberExpression') {
    let member = slot.parent
    slot = syntax.getContextSlot(member)
    if (kind !== 'clone' || slot.parent?.type !== 'MemberExpression') {
      return isWritten(member, slot) ? member : null
    }
  }
  return null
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
 * Lists the uses of a copy in source order: the references of the local name
 * that keeps it, or else the copy itself. A name that other code assigns has
 * none, as a reference may then read another value.
 *
 * @param node - Copy expression.
 * @param context - Mutator context of the file.
 * @returns The uses. An export specifier, such as `export { copy }`, is left
 *   out: it refers to the name from outside the runtime tree, where no write
 *   can stand.
 */
function getUses(node: Node, context: MutatorContext): readonly Node[] {
  let { sourceCode, syntax } = context
  let { parent } = syntax.getContextSlot(node)
  if (
    parent?.type !== 'VariableDeclarator' ||
    parent.id.type !== 'Identifier'
  ) {
    return [node]
  }
  let binding = sourceCode.getBinding(parent.id)!
  return binding.writes.length > 0 ?
      []
    : binding.references.filter(reference => syntax.isRuntimeNode(reference))
}

/**
 * Tells whether a member of the copy is written to or called as a method that
 * writes. Binding.writes records assignments to a name, not writes to its
 * properties.
 *
 * @param member - Member of the copy.
 * @param slot - Context slot of the member.
 * @returns Whether the code around the member changes the copy.
 */
function isWritten(member: MemberExpression, slot: NodeSlot): boolean {
  let { parent, key } = slot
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
 * Leaves a mapping function, a transfer list or the parts of a date intact.
 *
 * @param call - Array.from or structuredClone call, or new expression of a
 *   class.
 * @param kind - Copy operation of the call.
 * @param context - Mutator context of the file.
 * @returns Replacements for a single, positional argument.
 */
function removeCall(
  call: CallExpression | NewExpression,
  kind: Copy['kind'],
  context: MutatorContext,
): Replacement[] {
  let [argument] = call.arguments
  if (call.arguments.length !== 1 || argument!.type === 'SpreadElement') {
    return []
  }
  let input =
    isValueClass(kind) ? getOriginal(argument!, kind, context) : argument!
  return input ? removeCopy(call, { input, kind }, context) : []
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
