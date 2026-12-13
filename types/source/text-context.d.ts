/**
 * Where a text of code is read: the source type of its program and the kind of
 * function it stands in, which decide what `await` and `yield` mean there.
 */
export interface TextContext {
  /**
   * Source type of the program.
   */
  sourceType: 'commonjs' | 'module' | 'script'

  /**
   * Whether the function is a generator, where `yield` is an expression.
   */
  generator: boolean

  /**
   * Whether the function is async, where `await` is an expression.
   */
  async: boolean
}
