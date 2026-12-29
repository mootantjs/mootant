import type {
  Function as FunctionNode,
  ArrowFunctionExpression,
  PrivateIdentifier,
  MemberExpression,
  CallExpression,
  IdentifierName,
  ClassBody,
  Node,
} from 'oxc-parser'

import type { MutatorContext } from '../../../types/mutator/mutator-context'

import { isFunction } from '../../syntax/is-function'
import { getLiteralValue } from './get-literal-value'

/**
 * Finds the function that a call runs when the file shows it: one called by its
 * name (see `getNamedFunction`) or a method of the class around the call called
 * on `this` (see `getOwnMethod`). Anything else, such as an import, a method of
 * another object, an overloaded function or a function that only a `declare`
 * statement describes, gives null: without types its parameters are unknown.
 *
 * @param call - Call expression.
 * @param context - Mutator context of the file.
 * @returns The function with its body, or null when the file does not show it.
 */
export function getCalledFunction(
  call: CallExpression,
  context: MutatorContext,
): ArrowFunctionExpression | FunctionNode | null {
  let { syntax } = context
  let callee = syntax.unwrapParentheses(call.callee)
  let called =
    callee.type === 'MemberExpression' ?
      getOwnMethod(callee, context)
    : getNamedFunction(callee, context)
  return called && isFunction(called) && syntax.isRuntimeNode(called) ?
      called
    : null
}

/**
 * Lists the members of the class whose instance `this` refers to at a node: the
 * node sits in a method, a constructor, an accessor or the value of a field
 * that is not static, with only arrow functions in between, since any other
 * function has its own `this`. A computed key of a member belongs to the code
 * around the class.
 *
 * @param node - Node that uses `this`.
 * @param context - Mutator context of the file.
 * @returns Members of the class, or none when `this` is anything else.
 */
function getInstanceMembers(
  node: Node,
  context: MutatorContext,
): ClassBody['body'] {
  let { sourceCode } = context
  let slot = sourceCode.getSlot(node)
  while (slot.parent) {
    let { parent, key } = slot
    slot = sourceCode.getSlot(parent)
    switch (parent.type) {
      case 'FunctionDeclaration':
      case 'StaticBlock':
        return []
      case 'PropertyDefinition':
      case 'AccessorProperty':
      case 'MethodDefinition':
        if (key === 'value') {
          return parent.static ? [] : (slot.parent as ClassBody).body
        }
        break
      case 'FunctionExpression':
        if (slot.parent!.type !== 'MethodDefinition') {
          return []
        }
        break
      default:
        break
    }
  }
  return []
}

/**
 * Finds the method that a member of `this` names: the only member of the class
 * with that name that is not static, when it is a method rather than a field, a
 * getter or a setter. An overloaded method has a member for each signature.
 *
 * @param callee - Called member expression.
 * @param context - Mutator context of the file.
 * @returns The function of the method, which has no body when the method is
 *   only declared, or null when the class does not show one.
 */
function getOwnMethod(
  callee: MemberExpression,
  context: MutatorContext,
): Node | null {
  if (
    callee.computed ||
    context.syntax.unwrapParentheses(callee.object).type !== 'ThisExpression'
  ) {
    return null
  }
  let { property } = callee
  let [member, ...others] = getInstanceMembers(callee, context).filter(
    element =>
      'key' in element && !element.static && isNamed(element, property),
  )
  return (
      member?.type === 'MethodDefinition' &&
        member.kind === 'method' &&
        others.length === 0
    ) ?
      member.value
    : null
}

/**
 * Finds what a name that nothing assigns to calls: the function that declares
 * it, or the initializer of its `const`. The declaration of an overloaded
 * function is its first signature, which has no body. A `const` with a type of
 * its own gives nothing: calls follow that type, which may require a parameter
 * that the function has a default value for.
 *
 * @param callee - Called expression, without parentheses.
 * @param context - Mutator context of the file.
 * @returns The function or the initializer, which may be any expression, or
 *   null for any other name and for an expression that is not a name.
 */
function getNamedFunction(callee: Node, context: MutatorContext): Node | null {
  let binding = context.sourceCode.getBinding(callee)
  if (!binding || binding.writes.length > 0) {
    return null
  }
  let { declaration, kind } = binding
  if (kind === 'function') {
    return declaration
  }
  return (
      kind === 'const' &&
        declaration.type === 'VariableDeclarator' &&
        declaration.id.type === 'Identifier' &&
        !declaration.id.typeAnnotation &&
        declaration.init
    ) ?
      context.syntax.unwrapParentheses(declaration.init)
    : null
}

/**
 * Tells whether a member of a class has the name that a property reads, however
 * its key is written: `link`, `'link'` and `['link']` are one name, `#link` is
 * another. The name of any other computed key is unknown.
 *
 * @param member - Member of a class.
 * @param member.computed - Whether its key stands in brackets.
 * @param member.key - Its key.
 * @param property - Property of a member expression that is not computed.
 * @returns Whether the names are the same.
 */
function isNamed(
  { computed, key }: { computed: boolean; key: Node },
  property: PrivateIdentifier | IdentifierName,
): boolean {
  if (property.type === 'PrivateIdentifier') {
    return key.type === 'PrivateIdentifier' && key.name === property.name
  }
  let name =
    !computed && key.type === 'Identifier' ? key.name : getLiteralValue(key)
  return name === property.name
}
