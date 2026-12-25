import type {
  Function as FunctionNode,
  ArrowFunctionExpression,
  TSTypeReference,
  TSType,
  Node,
} from 'oxc-parser'

import type { MutatorContext } from '../../../types/mutator/mutator-context'
import type { TypeView } from './get-type-view'

import { unwrapExpression } from '../../tree/unwrap-expression'
import { getLiteralValue } from './get-literal-value'
import { getTypeView } from './get-type-view'

/**
 * Kind of a function that returns a `Promise<T>` without `async`: its default
 * is a promise resolved with an empty value that `T` allows.
 */
export interface PromiseKind {
  /**
   * Kind of the value the default resolves with: the kind of `T` when it has a
   * default of its own that `T` allows, a boolean, string, number, BigInt or
   * array; the kind that `T` otherwise allows (see `AllowedKind`); and `void`
   * for any other `T`, whose default resolves with `undefined`.
   */
  promise:
    AllowedKind | 'boolean' | 'string' | 'number' | 'bigint' | 'array' | 'void'
}

/**
 * Kind of the default that return-value writes in place of a returned value: a
 * type of the catalog's view, a kind that stands for `undefined` where a type
 * allows it (see `AllowedKind`), `void` for a function whose result is not
 * used, or a promise for a function that returns a `Promise<T>` without
 * `async`.
 */
export type ReturnValueKind =
  TypeView['type'] | PromiseKind | AllowedKind | 'void'

/**
 * Kind of the default of a type that has no empty value of its own and rejects
 * `undefined`, so the type check would drop that default: `null` for a declared
 * type that holds `null` but not `undefined`, and `date`, the date of time 0,
 * for the built-in `Date`.
 */
type AllowedKind = 'null' | 'date'

/**
 * Kinds of `T` whose own default a promise default resolves with.
 */
let resolvedKinds = new Set<string>([
  'boolean',
  'string',
  'number',
  'bigint',
  'array',
])

/**
 * Kinds without an empty value of their own, whose default is `undefined`
 * unless the type allows a better one (see `AllowedKind`).
 */
let openKinds = new Set<TypeView['type']>(['function', 'unknown', 'object'])

/**
 * Annotations of a function whose result is not used.
 */
let voidAnnotations = new Set([
  'TSUndefinedKeyword',
  'TSNeverKeyword',
  'TSVoidKeyword',
])

/**
 * Finds the kind of a returned value for return-value (catalog 4.14): `void`
 * when the annotation is `void`, `undefined`, `never`, `Promise<void>` of an
 * async function or an assertion signature; `boolean` for a predicate callback,
 * whose caller tests the truth of the result, a promise too; a promise kind for
 * a function that returns the global `Promise<T>` without `async`, whatever the
 * value (see `PromiseKind`); otherwise the type of the expression, and when it
 * is unknown or a promise that an async function returns, the type of the
 * return annotation (`Promise<T>` unwrapped for async functions, a type
 * predicate is `boolean`). An object, a function, an unknown type, or a string
 * or an array whose empty value the annotation rejects (see
 * `rejectsEmptyValue`) then gives way to the kind that the annotation allows,
 * or to `date` for a `new Date(…)` without an annotation (see `AllowedKind`).
 *
 * @param node - Node of the runtime tree that is, through wrappers, the
 *   argument of a `return` or the concise body of an arrow function.
 * @param context - Mutator context of the file.
 * @returns The kind, or null when the node is not a returned value or the
 *   result of its function is not observed (a generator, a constructor or a
 *   setter).
 */
export function getReturnValueKind(
  node: Node,
  context: MutatorContext,
): ReturnValueKind | null {
  let { sourceCode, syntax, hints } = context
  let { parent, key } = syntax.getContextSlot(node)
  let enclosing =
    parent?.type === 'ReturnStatement' ?
      syntax.getEnclosingFunction(parent)
    : null
  if (key === 'body' && parent?.type === 'ArrowFunctionExpression') {
    enclosing = parent
  }
  let owner = enclosing ? sourceCode.getSlot(enclosing).parent : null
  if (
    !enclosing ||
    enclosing.generator ||
    (owner?.type === 'MethodDefinition' &&
      (owner.kind === 'constructor' || owner.kind === 'set')) ||
    (owner?.type === 'Property' && owner.kind === 'set')
  ) {
    return null
  }
  let declared = getDeclaredType(enclosing)
  if (declared === 'void') {
    return 'void'
  }
  if (syntax.isBooleanContext(node)) {
    return 'boolean'
  }
  let promise = getPromiseKind(enclosing, context)
  if (promise) {
    return promise
  }
  let value = unwrapExpression(node)
  let inferred = hints.getType(value)
  let { type } = getTypeView(inferred)
  if (
    declared &&
    (type === 'unknown' ||
      (enclosing.async && inferred.kinds?.includes('promise')))
  ) {
    ;({ type } = getTypeView(hints.getAnnotationType(declared)))
  }
  if (
    declared &&
    (type === 'string' || type === 'array') &&
    rejectsEmptyValue(declared)
  ) {
    type = 'unknown'
  }
  if (!openKinds.has(type)) {
    return type
  }
  if (declared) {
    return getAllowedKind(declared, context) ?? type
  }
  return (
      value.type === 'NewExpression' &&
        inferred.className === 'Date' &&
        syntax.isGlobalName('Date')
    ) ?
      'date'
    : type
}

/**
 * Reads the promise kind of a function that returns a `Promise<T>` without
 * `async` (catalog 4.14). The annotation must name the global `Promise` (see
 * `isGlobalClass`).
 *
 * @param node - Function or arrow function.
 * @param context - Mutator context of the file.
 * @returns The kind, or null for any other function.
 */
function getPromiseKind(
  node: ArrowFunctionExpression | FunctionNode,
  context: MutatorContext,
): PromiseKind | null {
  let annotation = node.returnType?.typeAnnotation
  if (
    !annotation ||
    node.async ||
    !isGlobalClass(annotation, 'Promise', context)
  ) {
    return null
  }
  let result = annotation.typeArguments?.params[0]
  if (!result || voidAnnotations.has(result.type)) {
    return { promise: 'void' }
  }
  let { type } = getTypeView(context.hints.getAnnotationType(result))
  if (resolvedKinds.has(type) && !rejectsEmptyValue(result)) {
    return { promise: type as PromiseKind['promise'] }
  }
  return { promise: getAllowedKind(result, context) ?? 'void' }
}

/**
 * Finds the type that a function declares for the values it returns: its return
 * annotation, or `T` of an async function's `Promise<T>`.
 *
 * @param node - Function or arrow function.
 * @returns The type, `void` for a result that is not used, or null without an
 *   annotation.
 */
function getDeclaredType(
  node: ArrowFunctionExpression | FunctionNode,
): 'void' | TSType | null {
  let annotation = node.returnType?.typeAnnotation
  if (!annotation) {
    return null
  }
  let declared: undefined | TSType = annotation
  if (
    node.async &&
    annotation.type === 'TSTypeReference' &&
    annotation.typeName.type === 'Identifier' &&
    annotation.typeName.name === 'Promise'
  ) {
    declared = annotation.typeArguments?.params[0]
  }
  return (
      !declared ||
        voidAnnotations.has(declared.type) ||
        (declared.type === 'TSTypePredicate' && declared.asserts)
    ) ?
      'void'
    : declared
}

/**
 * Tells whether a type is a tuple with a required element, one that is neither
 * optional nor a rest element.
 *
 * @param type - Type node.
 * @returns Whether an empty array does not fit the type.
 */
function isNonEmptyTuple(type: TSType): boolean {
  let tuple =
    type.type === 'TSTypeOperator' && type.operator === 'readonly' ?
      type.typeAnnotation
    : type
  return (
    tuple.type === 'TSTupleType' &&
    tuple.elementTypes.some(
      element =>
        element.type !== 'TSRestType' &&
        element.type !== 'TSOptionalType' &&
        (element.type !== 'TSNamedTupleMember' || !element.optional),
    )
  )
}

/**
 * Finds the kind of the default that a declared type without an empty value of
 * its own allows in place of `undefined` (see `AllowedKind`). When a part of
 * the type is unknown, such as an imported name in a union with `null`, its
 * known parts decide.
 *
 * @param declared - Type of the returned value, or `T` of a `Promise<T>`.
 * @param context - Mutator context of the file.
 * @returns The kind, or null when the default stays `undefined`.
 */
function getAllowedKind(
  declared: TSType,
  context: MutatorContext,
): AllowedKind | null {
  let { knownKinds, kinds } = context.hints.getAnnotationType(declared)
  let held = new Set(kinds ?? knownKinds)
  if (held.has('null') && !held.has('undefined')) {
    return 'null'
  }
  return isGlobalClass(declared, 'Date', context) ? 'date' : null
}

/**
 * Tells whether a type names a built-in class that a default may create: the
 * name must refer to the global type (see `isGlobalTypeName`), and the program
 * must bind no value of that name (see `isGlobalName`), so a default written as
 * `Promise.resolve(…)` or `new Date(0)` creates what the annotation names.
 *
 * @param type - Declared type.
 * @param name - Class that the type must refer to.
 * @param context - Mutator context of the file.
 * @returns Whether the type is a reference to the class.
 */
function isGlobalClass(
  type: TSType,
  name: 'Promise' | 'Date',
  context: MutatorContext,
): type is TSTypeReference {
  return (
    type.type === 'TSTypeReference' &&
    type.typeName.type === 'Identifier' &&
    type.typeName.name === name &&
    context.syntax.isGlobalTypeName(type.typeName) &&
    context.syntax.isGlobalName(name)
  )
}

/**
 * Tells whether a type that holds `null` or `undefined` rejects the empty
 * string or array, the default of its other parts: they are all string literals
 * that are not empty, as in `'asc' | 'desc' | null`, or all tuples with a
 * required element, `readonly` ones too. Type names are not followed.
 *
 * @param declared - Type of the returned value, or `T` of a `Promise<T>`.
 * @returns Whether only `null` or `undefined` can stand for an empty value.
 */
function rejectsEmptyValue(declared: TSType): boolean {
  let parts = getUnionParts(declared)
  let values = parts.filter(
    part => part.type !== 'TSUndefinedKeyword' && part.type !== 'TSNullKeyword',
  )
  return (
    values.length < parts.length &&
    (values.every(isNonEmptyLiteral) || values.every(isNonEmptyTuple))
  )
}

/**
 * Lists the parts of a type: the members of a union, nested unions included, or
 * the type itself, through parentheses.
 *
 * @param type - Type node.
 * @returns Its parts in source order.
 */
function getUnionParts(type: TSType): TSType[] {
  let current = type
  while (current.type === 'TSParenthesizedType') {
    current = current.typeAnnotation
  }
  return current.type === 'TSUnionType' ?
      current.types.flatMap(getUnionParts)
    : [current]
}

/**
 * Tells whether a type is a string literal that is not empty.
 *
 * @param type - Type node.
 * @returns Whether its only value is such a string.
 */
function isNonEmptyLiteral(type: TSType): boolean {
  let value = type.type === 'TSLiteralType' ? getLiteralValue(type.literal) : ''
  return typeof value === 'string' && value !== ''
}
