import type { PresetSettings } from '../config/preset-settings'
import type { SyntaxHelpers } from '../syntax/syntax-helpers'
import type { SourceRange } from '../source/source-range'
import type { SourceCode } from '../source/source-code'
import type { TypeHints } from '../hints/type-hints'

/**
 * Everything a mutator may use while it visits one file.
 */
export interface MutatorContext<Options extends object = object> {
  /**
   * Tells whether a mutant of the mutator with the given id, a full id or
   * `./name` for a mutator of the same plugin, placed at the start of the
   * range, will run: the preset turned the mutator on, and no ignore directive
   * of the file covers a mutant placed there. A mutant is placed where reports
   * show it: at the start of its focus when it has one, and of the node it
   * replaces otherwise, so pass that focus or that node. Mutators use it to
   * skip a variant only while the mutant that makes it redundant will run.
   */
  isActive(id: string, range: SourceRange): boolean

  /**
   * Settings shared by every mutator of the preset, frozen.
   */
  settings: Readonly<PresetSettings>

  /**
   * Tells whether the preset turned on the mutator with the given id: a full
   * id, or `./name` for a mutator of the same plugin.
   */
  isEnabled(id: string): boolean

  /**
   * Options from the preset, merged over `meta.defaultOptions` and frozen.
   */
  options: Readonly<Options>

  /**
   * Text, comments and tree of the file, with helpers that locate tokens and
   * build replacement texts.
   */
  sourceCode: SourceCode

  /**
   * Questions about the syntactic position of a node.
   */
  syntax: SyntaxHelpers

  /**
   * What is known about the runtime types of expressions.
   */
  hints: TypeHints

  /**
   * Path of the file as reports print it.
   */
  file: string

  /**
   * Id of the running mutator: `name` or `plugin/name`.
   */
  id: string
}
