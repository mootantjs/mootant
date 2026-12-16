import type { SourceRange } from './source-range'

/**
 * Code of a component template that mootant mutates, with how the synthetic
 * module that oxc parses holds it.
 */
export interface TemplateExpression extends SourceRange {
  /**
   * `condition` for an expression whose truthiness the template reads, such as
   * the test of an `#if` block, which the module holds as the test of an `if`
   * statement; `value` for any other expression, which it holds as an array
   * element; `declaration` for a declaration tag such as a `@const` tag, which
   * it holds in a block of its own; `handler` for a Svelte event handler, whose
   * result is discarded, which it holds like a value; `event` for a Vue event
   * handler, which may be a list of statements, which it holds in a block of
   * its own, or in parentheses when it starts with `function`.
   */
  wrap: 'declaration' | 'condition' | 'handler' | 'event' | 'value'

  /**
   * Text that ends the template code around the expression, which no
   * replacement may contain: the quote of a Vue attribute or the `}}` of a Vue
   * interpolation. Vue also decodes character references in both, so a
   * replacement must not contain one. Omitted for Svelte, which reads its
   * expressions as JavaScript.
   */
  delimiter?: '}}' | '"' | "'"

  /**
   * Names starting with `$` that the blocks of a Svelte template around the
   * code declare for it, which the synthetic module does not: the parameters of
   * a snippet, the item and index of an `#each` block, and the value of `:then`
   * and the error of `:catch` of an `#await` block. The compiler reads such a
   * name as a plain name, not as a rune. Omitted when there are none, and for
   * Vue. Names of `@const` and declaration tags, of snippets and of `let:`
   * directives are left out, so a call of one that shadows a rune is read as
   * the rune, and the mutants that the rune would not take, such as the removal
   * of an argument, are skipped as `compiler-macro`. This errs on the safe
   * side: their scope follows the fragments of the template and, for the
   * children of a component, its slots, and a name read beyond it would let a
   * mutant change a real rune, which would then not compile.
   */
  declared?: readonly string[]
}
