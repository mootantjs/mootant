import type { ArrayExpression, Program, Node } from 'oxc-parser'

import type { MutatorContext } from '../../types/mutator/mutator-context'
import type { Replacement } from '../../types/mutator/replacement'
import type { CoreNote } from '../../types/mutant/core-note'
import type { Mutator } from '../../types/mutator/mutator'

import { getCalleeName } from '../tree/get-callee-name'

/**
 * Pattern of the names of React hooks, whose last argument may be a dependency
 * list.
 */
const HOOK_PATTERN = /^use[0-9A-Z]/u

/**
 * Hooks with a dependency array in their second argument.
 */
let dependencyHooks = new Set([
  'useInsertionEffect',
  'useLayoutEffect',
  'useCallback',
  'useEffect',
  'useMemo',
])

/**
 * Local names that the import declarations of each program declare, type-only
 * ones included, read once per program.
 */
let importNames = new WeakMap<Program, ReadonlySet<string>>()

/**
 * Removes one element from an array literal, or puts undefined into an empty
 * one (catalog 4.2). A removal replaces the element with an empty text, which
 * removes it with its comma. Each removal (T6) is solitary over the removed
 * element, so the pipeline drops it while a mutant inside the element will run.
 * Arrays with holes get nothing; the `[undefined]` of the empty dependency list
 * of a React hook, and of an array that is only pushed to and joined with an
 * empty separator (see `isJoinedArray`), follows as a skipped replacement when
 * the name `undefined` surely holds the global value (see `isGlobalName`): a
 * parameter, a local or a declaration that another script block of a component
 * makes may give it any value. For a nonempty dependency list, the removal of a
 * hook result that stays the same object across renders is skipped when no
 * spread comes before it: React compares the dependencies by position, and a
 * spread whose length changes moves the elements after it.
 */
export let arrayElement: Mutator = {
  create(context) {
    let { syntax } = context
    return {
      ArrayExpression(node) {
        let { elements } = node
        if (elements.includes(null)) {
          return []
        }
        if (elements.length === 0) {
          let replacement: Replacement = { text: '[undefined]', node }
          if (!syntax.isGlobalName('undefined')) {
            return [replacement]
          }
          if (isHookDependencies(node, context)) {
            replacement.skip = {
              reason:
                'an empty hook dependency list and [undefined] never change, so the hook behaves the same',
              rule: 'hook-dependencies',
            } satisfies CoreNote
          } else if (syntax.isJoinedArray(node)) {
            replacement.skip = {
              reason:
                "the array is only pushed to and joined with '', which writes undefined as an empty string",
              rule: 'joined-array',
            } satisfies CoreNote
          }
          return [replacement]
        }
        let owner = getHookOwner(node, context)
        let spread =
          owner ?
            elements.findIndex(element => element!.type === 'SpreadElement')
          : -1
        return elements.map((element, index) => {
          let removal: Replacement = {
            solitary: [element!],
            node: element!,
            text: '',
          }
          if (
            owner &&
            (spread === -1 || index < spread) &&
            isStableDependency(element!, owner, context)
          ) {
            removal.skip = {
              reason:
                'the dependency stays the same object across renders of this component',
              rule: 'stable-identity',
            } satisfies CoreNote
          }
          return removal
        })
      },
    }
  },
  meta: {
    description:
      'Removes one element from an array literal, or puts undefined into an empty one.',
    url: 'https://mootant.org/mutators/array-element',
  },
}

/**
 * Follows named imports, including aliases, and namespace or default imports.
 * The heuristic also accepts unbound React hook names and the React global.
 * `isReactCall` of `@mootant/plugin-react` recognizes React calls the same way
 * for the mutators of the plugin; a fix to one of the two belongs in both.
 *
 * @param callee - Called expression.
 * @param context - File and scopes.
 * @returns React export name or an empty string for unrelated calls.
 */
function getHookName(callee: Node, context: MutatorContext): string {
  let { sourceCode, syntax } = context
  let target = syntax.unwrapExpression(callee)
  if (target.type === 'Identifier') {
    let imported = sourceCode.getImport(target)
    if (imported) {
      /**
       * The kind check only narrows the type: a namespace import has a null
       * name, which matches no hook either.
       */
      return imported.source === 'react' && imported.kind === 'named' ?
          imported.name
        : ''
    }
    return (
        HOOK_PATTERN.test(target.name) && isUnimported(target.name, context)
      ) ?
        target.name
      : ''
  }
  if (target.type !== 'MemberExpression') {
    return ''
  }
  let object = syntax.unwrapExpression(target.object)
  if (object.type !== 'Identifier') {
    return ''
  }
  let imported = sourceCode.getImport(object)
  let react =
    imported ?
      imported.source === 'react' &&
      (imported.kind === 'namespace' || imported.name === 'default')
    : object.name === 'React' && isUnimported('React', context)
  return react ? (syntax.getMemberPath(target)?.[1] ?? '') : ''
}

/**
 * Matches a local ref or the stable second result of a state, reducer or
 * transition hook. Any reassignment invalidates the match. Values inherited
 * from another component may change independently. A name declared outside the
 * runtime tree, such as by a `declare` statement, is not local.
 * `isStableHookValue` of `@mootant/plugin-react` makes the same match for the
 * skips of the plugin, such as `react/stable-dependencies` for an effect list
 * whose elements all match; a fix to one of the two belongs in both.
 *
 * @param element - Dependency as written.
 * @param owner - Function containing the consumer hook.
 * @param context - File and scopes.
 * @returns Whether removing this dependency leaves the same triggers.
 */
function isStableDependency(
  element: Node,
  owner: Node,
  context: MutatorContext,
): boolean {
  let { sourceCode, syntax } = context
  let binding = sourceCode.getBinding(syntax.unwrapExpression(element))
  if (!binding || binding.writes.length > 0) {
    return false
  }
  let { declaration, identifier } = binding
  if (
    declaration.type !== 'VariableDeclarator' ||
    !declaration.init ||
    !syntax.isRuntimeNode(declaration) ||
    syntax.getEnclosingFunction(declaration) !== owner
  ) {
    return false
  }
  let init = syntax.unwrapExpression(declaration.init)
  if (init.type !== 'CallExpression') {
    return false
  }
  let name = getHookName(init.callee, context)
  let { id } = declaration
  return id === identifier ?
      name === 'useRef'
    : id.type === 'ArrayPattern' &&
        id.elements[1] === identifier &&
        ['useTransition', 'useReducer', 'useState'].includes(name)
}

/**
 * Type-only imports do not create value bindings, so `isGlobalName` accepts
 * their local names. Don't interpret them as automatically imported hooks or a
 * global React namespace. The names are read once per program (see
 * `importNames`).
 *
 * @param name - Local name of a possible global.
 * @param context - File and scopes.
 * @returns Whether the file leaves this name undeclared and unimported.
 */
function isUnimported(name: string, context: MutatorContext): boolean {
  if (!context.syntax.isGlobalName(name)) {
    return false
  }
  let { program } = context.sourceCode
  let names = importNames.get(program)
  if (!names) {
    names = new Set(
      program.body.flatMap(statement =>
        statement.type === 'ImportDeclaration' ?
          statement.specifiers.map(specifier => specifier.local.name)
        : [],
      ),
    )
    importNames.set(program, names)
  }
  return !names.has(name)
}

/**
 * Finds the function around a call that passes the array as the second and last
 * argument of one of the `dependencyHooks`, whose dependency list React
 * compares element by element with the one of the previous render. A custom
 * `useX` hook may read the list otherwise, as data or as a cache key, so it
 * does not count here, unlike in the check of an empty list
 * (`isHookDependencies`), which takes any `useX` name as catalog 4.2 does.
 *
 * @param node - Array literal.
 * @param context - File and scopes.
 * @returns The function containing the hook, or null for another array.
 */
function getHookOwner(
  node: ArrayExpression,
  context: MutatorContext,
): Node | null {
  let { parent, index } = context.syntax.getContextSlot(node)
  if (
    index !== 1 ||
    parent?.type !== 'CallExpression' ||
    parent.arguments.length !== 2 ||
    !dependencyHooks.has(getHookName(parent.callee, context))
  ) {
    return null
  }
  return context.syntax.getEnclosingFunction(parent)
}

/**
 * Tells whether an empty array is the dependency list of a hook, custom ones
 * included (catalog 4.2, EQ): the last of at least two arguments of a call
 * whose callee name starts with `use` and a capital letter or a digit.
 * `[undefined]` never changes either, so the hook behaves the same.
 *
 * @param node - Empty array literal.
 * @param context - Mutator context of the file.
 * @returns Whether the array is a hook dependency list.
 */
function isHookDependencies(
  node: ArrayExpression,
  context: MutatorContext,
): boolean {
  let { parent, index } = context.syntax.getContextSlot(node)
  if (
    parent?.type !== 'CallExpression' ||
    parent.arguments.length < 2 ||
    index !== parent.arguments.length - 1
  ) {
    return false
  }
  return HOOK_PATTERN.test(getCalleeName(parent.callee) ?? '')
}
