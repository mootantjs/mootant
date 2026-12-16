import type { SourceRange } from '../source/source-range'

/**
 * Code that a framework compiler reads as written, such as a Svelte rune call,
 * the name of a rune or a Vue compiler macro. A replacement that covers the
 * code and lies inside its region would move it into a branch of the mutant
 * switch, where the compiler rejects it or reads it differently, or, for a pin
 * of a rune whose arguments the compiler counts (see `only`), would change how
 * many arguments the call has.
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
   * Why such a replacement is skipped, worded to follow `skipped: `.
   */
  reason: string
}
