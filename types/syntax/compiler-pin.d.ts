import type { SourceRange } from '../source/source-range'

/**
 * Code that a framework compiler reads as written, such as a Svelte rune call,
 * the name of a rune or a Vue compiler macro. A replacement that covers the
 * code and lies inside its region would move it into a branch of the mutant
 * switch, where the compiler rejects it or reads it differently, or, for a pin
 * of a rune whose arguments the compiler counts (see `only`), would change how
 * many arguments the call has. A pin of code that a build-time macro reads all
 * through (see `inside`) skips the replacements of the nodes inside the code
 * instead.
 */
export interface CompilerPin extends SourceRange {
  /**
   * Changes that the pin skips when it does not skip every one that covers the
   * code: `expression` skips a change hosted as an expression, such as a
   * replaced call or a removed argument, and not a statement changed as a
   * whole, which keeps the code a statement of its own; `argument` skips only
   * the removal of an argument, which changes how many arguments a call has.
   */
  only?: 'expression' | 'argument'

  /**
   * Range in which hosting a replacement that covers the code moves it.
   */
  region: SourceRange

  /**
   * Whether the pin skips the replacement of every node inside the code, short
   * of the whole code, rather than the replacements that cover it: a build-time
   * macro reads the whole JSX element, call or tagged template as written, so a
   * switch inside it changes what the macro builds even with no mutant on, and
   * a changed copy of it in a switch around it is one more use of the macro,
   * which the macro may reject. A replacement of the whole code keeps a copy as
   * written in the branch of the original.
   */
  inside?: boolean

  /**
   * Why such a replacement is skipped, worded to follow `skipped: `.
   */
  reason: string
}
