import type { MutatorSetting } from '../../types/mutator/mutator-setting'

import { findClosestName } from '../text/find-closest-name'
import { corePlugin } from './core-plugin'

/**
 * Values of the options of built-in mutators that are not true or false, keyed
 * by option name. Every other option takes true or false.
 */
const OPTION_VALUES: Record<string, readonly string[]> = {
  nullishSwap: ['distinguishing', 'always'],
}

/**
 * Finds what is wrong with the options that a mutator setting gives a built-in
 * mutator: each must be a key of its `meta.defaultOptions` and hold a value
 * that the option takes. Options of plugin mutators and of unknown ids are not
 * checked.
 *
 * @param id - Mutator id the setting is keyed by.
 * @param setting - Setting read from a configuration file or a plugin preset.
 * @returns Description of the first problem, or null when there is none.
 */
export function getOptionsProblem(
  id: string,
  setting: MutatorSetting,
): string | null {
  if (!Array.isArray(setting) || !Object.hasOwn(corePlugin.mutators, id)) {
    return null
  }
  let defaults = corePlugin.mutators[id]!.meta.defaultOptions ?? {}
  let names = Object.keys(defaults)
  let options = setting[1] as Record<string, unknown>
  for (let [name, value] of Object.entries(options)) {
    if (!Object.hasOwn(defaults, name)) {
      let closest = findClosestName(name, names)
      let suggestion = closest === null ? '' : ` (did you mean "${closest}"?)`
      return `"${name}" is not an option${suggestion}`
    }
    let values: readonly unknown[] = OPTION_VALUES[name] ?? [true, false]
    if (!values.includes(value)) {
      let listed = values.map(item => JSON.stringify(item)).join(' or ')
      return `"${name}" is not ${listed}`
    }
  }
  return null
}
