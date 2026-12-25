import type { Function as FunctionNode } from 'oxc-parser'

import { parseSync } from 'oxc-parser'

/**
 * Reads the names of the type parameters that a component declares in an
 * attribute of its script tag, such as `T extends string, U`: the text that
 * TypeScript takes between `<` and `>` after the name of a function.
 *
 * @param text - Value of the attribute.
 * @returns Names in source order; none for a text that does not parse.
 */
export function readTypeParameters(text: string): string[] {
  let { program } = parseSync(
    'component.ts',
    `function component<${text}\n>() {}`,
  )
  let [component] = program.body as FunctionNode[]
  if (!component) {
    return []
  }
  return component.typeParameters!.params.map(({ name }) => name.name)
}
