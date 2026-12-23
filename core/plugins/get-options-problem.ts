import type { MutatorSetting } from '../../types/mutator/mutator-setting'
import type { CoreMutatorMeta } from '../../types/mutator/core-mutator'

import { findClosestName } from '../text/find-closest-name'
import { corePlugin } from './core-plugin'

/**
 * Finds what is wrong with the options that a mutator setting gives a built-in
 * mutator: each must be a key of its `meta.defaultOptions` and hold one of the
 * values that `meta.optionValues` lists for it, or true or false when it lists
 * none. Options of unknown ids are not checked, nor are those of plugin
 * mutators, which `assertMutatorOptions` leaves to their plugins.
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
  let { defaultOptions = {}, optionValues = {} } = corePlugin.mutators[id]!
    .meta as CoreMutatorMeta<Record<string, unknown>>
  let names = Object.keys(defaultOptions)
  let options = setting[1] as Record<string, unknown>
  for (let [name, value] of Object.entries(options)) {
    if (!Object.hasOwn(defaultOptions, name)) {
      let closest = findClosestName(name, names)
      let suggestion = closest === null ? '' : ` (did you mean "${closest}"?)`
      return `"${name}" is not an option${suggestion}`
    }
    let values = optionValues[name] ?? [true, false]
    if (!values.includes(value)) {
      let listed = values.map(item => JSON.stringify(item)).join(' or ')
      return `"${name}" is not ${listed}`
    }
  }
  return null
}
