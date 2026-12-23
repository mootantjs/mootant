import type { MutatorMeta } from './mutator-meta'
import type { Mutator } from './mutator'

/**
 * Static description of a built-in mutator.
 */
export interface CoreMutatorMeta<
  Options extends object,
> extends MutatorMeta<Options> {
  /**
   * Values of the options that take other values than true and false, keyed by
   * option name, for the check of the options in a configuration or a preset.
   */
  optionValues?: { [Name in keyof Options]?: readonly Options[Name][] }
}

/**
 * Built-in mutator that has an option with other values than true and false.
 */
export interface CoreMutator<Options extends object> extends Mutator<Options> {
  /**
   * Description of the mutator with the values of its options.
   */
  meta: CoreMutatorMeta<Options>
}
