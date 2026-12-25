import type {
  TSPropertySignature,
  FormalParameterRest,
  VariableDeclarator,
  AssignmentPattern,
  BindingPattern,
  ObjectPattern,
  Node,
} from 'oxc-parser'

import type { TypeInference } from '../../types/hints/type-inference'
import type { InferredType } from '../../types/hints/inferred-type'
import type { TreeIndex } from '../../types/syntax/tree-index'
import type { ValueKind } from '../../types/hints/value-kind'
import type { Binding } from '../../types/syntax/binding'

import { findTypeParameterOwner } from './find-type-parameter-owner'
import { unwrapParentheses } from '../tree/unwrap-parentheses'
import { inferAnnotationType } from './infer-annotation-type'
import { unwrapExpression } from '../tree/unwrap-expression'
import { unionInferredTypes } from './union-inferred-types'
import { createInferredType } from './create-inferred-type'
import { NON_NULLISH_KINDS } from './non-nullish-kinds'
import { getAssertedType } from './get-asserted-type'

/**
 * Types of the expressions that are never undefined, whatever they read:
 * literals, templates, object and array literals, functions, classes, `new`
 * expressions and binary operations.
 */
let definedValueTypes = new Set<string>([
  'ArrowFunctionExpression',
  'FunctionExpression',
  'BinaryExpression',
  'ObjectExpression',
  'ArrayExpression',
  'ClassExpression',
  'TemplateLiteral',
  'NewExpression',
  'Literal',
])

/**
 * Infers the type of a same-file name from its declaration: an annotation, an
 * initializer, a default value, or the kind of declaration. Writes after the
 * declaration are not read.
 *
 * @param binding - Declared name.
 * @param inference - Recursion context of the provider.
 * @returns Kinds of the values the name can hold, or unknown.
 */
export function inferBindingType(
  binding: Binding,
  inference: TypeInference,
): InferredType {
  switch (binding.kind) {
    case 'parameter':
      return inferParameterType(binding, inference)
    case 'namespace':
    case 'enum':
      return createInferredType(['object'])
    case 'function':
    case 'class':
      return createInferredType(['function'])
    case 'const':
    case 'using':
    case 'let':
    case 'var':
      return inferVariableType(binding, inference)
    default:
      return createInferredType(null)
  }
}

/**
 * Searches type literals and local interfaces, including their base types.
 * Follow each declaration once. Leave multiple signatures for the same name and
 * references with type arguments to a type checker.
 *
 * @param type - Type of the current object in the pattern.
 * @param name - Property as named before renaming.
 * @param inference - Recursion context of the provider.
 * @returns The sole property signature, or null if missing or ambiguous.
 */
function findProperty(
  type: Node,
  name: string,
  inference: TypeInference,
): TSPropertySignature | null {
  let { typeReferences } = inference.scopes
  let pending = [type]
  let seen = new Set<Node>()
  let match: TSPropertySignature | null = null
  while (pending.length > 0) {
    let node = pending.pop()!
    if (seen.has(node)) {
      continue
    }
    seen.add(node)
    switch (node.type) {
      case 'TSTypeAliasDeclaration':
      case 'TSParenthesizedType':
        pending.push(node.typeAnnotation)
        break
      case 'TSInterfaceDeclaration':
      case 'TSTypeLiteral': {
        let members =
          node.type === 'TSTypeLiteral' ? node.members : node.body.body
        for (let member of members) {
          if (
            member.type === 'TSPropertySignature' &&
            !member.computed &&
            member.key.type === 'Identifier' &&
            member.key.name === name
          ) {
            if (match) {
              return null
            }
            match = member
          }
        }
        if (node.type === 'TSInterfaceDeclaration') {
          for (let base of node.extends) {
            pending.push(base)
          }
        }
        break
      }
      case 'TSInterfaceHeritage':
      case 'TSTypeReference': {
        let id =
          node.type === 'TSTypeReference' ? node.typeName : node.expression
        let declaration = typeReferences.get(id)
        /**
         * A reference with type arguments is not followed: the search reads a
         * declaration as written, and the arguments may add members, as `T`
         * does in `type Box<T> = T & { x?: number }`.
         */
        if (
          declaration &&
          !node.typeArguments &&
          id.type === 'Identifier' &&
          !findTypeParameterOwner(node, id.name, inference)
        ) {
          pending.push(declaration)
        }
        break
      }
      case 'TSIntersectionType':
        for (let part of node.types) {
          pending.push(part)
        }
        break
      default:
        break
    }
  }
  return match
}

/**
 * Reads an object parameter's annotation one property at a time, including
 * renamed and nested properties. A default that is never undefined by its
 * syntax or by the declaration of the name it reads (see `isDefinedDefault`)
 * removes undefined; any other default keeps undefined for an optional
 * property, as its value is not inferred. A rest element is an array or an
 * object by its pattern, whatever the annotation says.
 *
 * @param pattern - Destructuring pattern of the parameter.
 * @param identifier - Identifier that declares the name.
 * @param inference - Recursion context of the provider.
 * @returns Kinds allowed by the property, or unknown for unsupported patterns
 *   and for a rest element outside the runtime tree, such as one of an
 *   overload.
 */
function inferDestructuredType(
  pattern: Node,
  identifier: Node,
  inference: TypeInference,
): InferredType {
  let { slots } = inference.tree
  let rest = slots.get(identifier)?.parent
  if (rest?.type === 'RestElement') {
    return createInferredType([
      slots.get(rest)!.parent!.type === 'ArrayPattern' ? 'array' : 'object',
    ])
  }
  let current = pattern.type === 'AssignmentPattern' ? pattern.left : pattern
  if (current.type !== 'ObjectPattern' || !current.typeAnnotation) {
    return createInferredType(null)
  }
  let type = current.typeAnnotation.typeAnnotation
  while (current.type === 'ObjectPattern') {
    let field: ObjectPattern['properties'][number] = current.properties.find(
      item => item.start <= identifier.start && item.end >= identifier.end,
    )!
    if (
      field.type !== 'Property' ||
      field.computed ||
      field.key.type !== 'Identifier'
    ) {
      break
    }
    let member = findProperty(type, field.key.name, inference)
    if (!member?.typeAnnotation) {
      break
    }
    type = member.typeAnnotation.typeAnnotation
    let value: Node = field.value
    let fallback = value.type === 'AssignmentPattern' ? value.right : null
    current = value.type === 'AssignmentPattern' ? value.left : value
    if (current === identifier) {
      let inferred = inferAnnotationType(type, inference)
      if (fallback && isDefinedDefault(fallback, inference)) {
        return createInferredType(
          inferred.kinds?.filter(kind => kind !== 'undefined') ?? null,
          inferred.className,
        )
      }
      return member.optional ?
          unionInferredTypes([inferred, createInferredType(['undefined'])])
        : inferred
    }
  }
  return createInferredType(null)
}

/**
 * Infers the type of a variable from its loop head, annotation or initializer.
 * A `let` or `var` keeps its initializer's kinds in TypeScript, where later
 * writes must conform. In JavaScript, where nothing stops a write of another
 * type, it adds `null`, `undefined` and the kinds of every write, and keeps the
 * class of the initializer only when every write has it. In TypeScript an
 * asserted initializer gives the asserted type, which later writes must conform
 * to.
 *
 * @param binding - Binding declared by a variable declarator.
 * @param inference - Recursion context of the provider.
 * @returns Kinds of the values the variable can hold, or unknown.
 */
function inferVariableType(
  binding: Binding,
  inference: TypeInference,
): InferredType {
  let declarator = binding.declaration as VariableDeclarator
  let { init, id } = declarator
  if (id !== binding.identifier) {
    return createInferredType(null)
  }
  let head = getLoopHead(inference.tree, declarator)
  if (head) {
    return createInferredType(
      head.type === 'ForInStatement' ? ['string'] : null,
    )
  }
  if (id.typeAnnotation) {
    return inferAnnotationType(id.typeAnnotation, inference)
  }
  if (!init) {
    return createInferredType(null)
  }
  let type = inference.infer(init)
  if (binding.kind === 'const' || binding.kind === 'using') {
    return type
  }
  let kinds = type.kinds ?? []
  if (kinds.every(kind => kind === 'null' || kind === 'undefined')) {
    return createInferredType(null)
  }
  if (inference.language === 'javascript') {
    return unionInferredTypes([
      createInferredType([...kinds, 'null', 'undefined'], type.className),
      ...binding.writes.map(write => inferWriteType(write, kinds, inference)),
    ])
  }
  let value = unwrapParentheses(init)
  let asserted =
    value.type === 'TSAsExpression' || value.type === 'TSTypeAssertion' ?
      getAssertedType(value)
    : null
  if (asserted) {
    return inferAnnotationType(asserted, inference)
  }
  return value.type === 'ObjectExpression' && value.properties.length === 0 ?
      createInferredType(NON_NULLISH_KINDS)
    : type
}

/**
 * Infers the type of a parameter from its annotation, its default value or its
 * rest element.
 *
 * @param binding - Binding declared by a parameter.
 * @param inference - Recursion context of the provider.
 * @returns Kinds of the values the parameter can hold, or unknown.
 */
function inferParameterType(
  binding: Binding,
  inference: TypeInference,
): InferredType {
  let { declaration, identifier } = binding
  let parameter = (
    declaration.type === 'TSParameterProperty' ?
      declaration.parameter
    : declaration) as FormalParameterRest | BindingPattern
  switch (parameter.type) {
    case 'AssignmentPattern':
      if (parameter.left === identifier) {
        return inferDefaultedType(parameter, inference)
      }
      break
    case 'RestElement':
      if (parameter.argument === identifier) {
        return parameter.typeAnnotation ?
            inferAnnotationType(parameter.typeAnnotation, inference)
          : createInferredType(['array'])
      }
      break
    case 'Identifier':
      if (parameter.typeAnnotation) {
        let type = inferAnnotationType(parameter.typeAnnotation, inference)
        return (parameter as { optional?: boolean }).optional ?
            unionInferredTypes([type, createInferredType(['undefined'])])
          : type
      }
      return createInferredType(null)
    default:
      break
  }
  return inferDestructuredType(parameter, identifier, inference)
}

/**
 * Infers the kinds a JavaScript write gives a variable. An `=` or a logical
 * assignment gives the kinds of its right side, `+=` a number, or also a string
 * when its right side is known to hold something else, any other compound
 * assignment and an update a number; each of them keeps a BigInt the variable
 * may hold. A destructuring or a loop head is unknown.
 *
 * @param write - Write of the variable, as recorded by the scope analysis.
 * @param kinds - Kinds of the initializer.
 * @param inference - Recursion context of the provider.
 * @returns Kinds of the written value, or unknown.
 */
function inferWriteType(
  write: Node,
  kinds: readonly ValueKind[],
  inference: TypeInference,
): InferredType {
  let numeric: ValueKind[] =
    kinds.includes('bigint') ? ['bigint', 'number'] : ['number']
  if (write.type === 'UpdateExpression') {
    return createInferredType(numeric)
  }
  if (
    write.type !== 'AssignmentExpression' ||
    write.left.type !== 'Identifier'
  ) {
    return createInferredType(null)
  }
  let { operator, right } = write
  switch (operator) {
    case '&&=':
    case '||=':
    case '??=':
    case '=':
      return inference.infer(right)
    case '+=':
      return createInferredType(
        mayConcatenate(inference.infer(right)) ?
          [...numeric, 'string']
        : numeric,
      )
    default:
      return createInferredType(numeric)
  }
}

/**
 * Tells whether the default value of a destructured name is never undefined: a
 * value that is never undefined by its syntax (see `isDefinedValue`), or,
 * through parentheses and TypeScript expression wrappers, a name that a
 * function or class declares or that a `const` declares with such a value as
 * its initializer. The name is followed one step only, without inferring its
 * value, so a name declared any other way may be undefined: an import, a `let`
 * or `var`, a parameter, a destructured `const`, or a `const` whose initializer
 * is another name.
 *
 * @param value - Default value of a destructured name.
 * @param inference - Recursion context of the provider.
 * @returns Whether the default cannot be undefined.
 */
function isDefinedDefault(value: Node, inference: TypeInference): boolean {
  let node = unwrapExpression(value)
  if (node.type !== 'Identifier') {
    return isDefinedValue(node)
  }
  let binding = inference.scopes.bindings.get(node)
  switch (binding?.kind) {
    case 'function':
    case 'class':
      return true
    case 'const': {
      let { init, id } = binding.declaration as VariableDeclarator
      return id === binding.identifier && init !== null && isDefinedValue(init)
    }
    default:
      return false
  }
}

/**
 * Infers the type of a parameter with a default value. Without an annotation it
 * is the default's type without `undefined` in TypeScript, where the compiler
 * checks what callers pass, and unknown in JavaScript, where the default says
 * nothing about the arguments.
 *
 * @param parameter - Parameter with a default value.
 * @param inference - Recursion context of the provider.
 * @returns Kinds of the values the parameter can hold, or unknown.
 */
function inferDefaultedType(
  parameter: AssignmentPattern,
  inference: TypeInference,
): InferredType {
  let { right, left } = parameter
  if (left.typeAnnotation) {
    return inferAnnotationType(left.typeAnnotation, inference)
  }
  if (inference.language === 'javascript') {
    return createInferredType(null)
  }
  let { className, kinds } = inference.infer(right)
  return createInferredType(
    kinds?.filter(kind => kind !== 'undefined') ?? null,
    className,
  )
}

/**
 * Finds the loop whose head declares a variable.
 *
 * @param tree - Runtime tree of the file.
 * @param declarator - Variable declarator.
 * @returns The `for...in` or `for...of` statement whose `left` holds the
 *   declaration, or null.
 */
function getLoopHead(
  tree: TreeIndex,
  declarator: VariableDeclarator,
): Node | null {
  let declaration = tree.slots.get(declarator)?.parent
  if (!declaration) {
    return null
  }
  let { parent, key } = tree.slots.get(declaration)!
  return key === 'left' ? parent : null
}

/**
 * Tells from its syntax alone whether a value is never undefined: a literal, a
 * template, an object or array literal, a function, a class, a `new`
 * expression, or a unary or binary operation other than `void`, through
 * parentheses and TypeScript expression wrappers. A name, a call or any other
 * expression may be undefined, as its value is not inferred.
 *
 * @param value - Default value of a destructured name, or the initializer of
 *   the `const` that such a default names.
 * @returns Whether the value cannot be undefined.
 */
function isDefinedValue(value: Node): boolean {
  let node = unwrapExpression(value)
  return (
    definedValueTypes.has(node.type) ||
    (node.type === 'UnaryExpression' && node.operator !== 'void')
  )
}

/**
 * Tells whether the right side of a `+=` is known to hold a value that is not a
 * number or a BigInt, which turns the sum into a string. An unknown right side
 * leaves the sum numeric, so a numeric accumulator keeps its type.
 *
 * @param type - Inferred type of the right side.
 * @returns Whether some known kind is neither a number nor a BigInt.
 */
function mayConcatenate(type: InferredType): boolean {
  return (
    type.kinds?.some(kind => kind !== 'number' && kind !== 'bigint') === true
  )
}
