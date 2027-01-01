import type { SkipCategory } from '../../types/mutant/skip-category'
import type { Plugin } from '../../types/config/plugin'

import { getSettingsProblem } from './get-settings-problem'
import { getOptionsProblem } from './get-options-problem'
import { isMutatorSetting } from './is-mutator-setting'
import { isRecord } from './is-record'

/**
 * Start and shape of a web address written in full: `http://` or `https://`,
 * then text without spaces and backslashes that does not start with a slash.
 */
const WEB_ADDRESS_PATTERN = /^https?:\/\/[^\s/\\][^\s\\]*$/iu

/**
 * Every category of a skip rule.
 */
const SKIP_CATEGORIES: Record<SkipCategory, true> = {
  equivalent: true,
  duplicate: true,
  subsumed: true,
  timeout: true,
  invalid: true,
  owned: true,
  noise: true,
}

/**
 * Checks the shape of a plugin loaded at runtime: an object with a `mutators`
 * object of mutators, each with a `create` function and a `meta` object with a
 * description, an optional function that checks the options of the mutator and
 * an optional `http` or `https` address, optional skip rules with a category
 * and a heuristic flag, and optional presets with a description, mutator
 * settings with only known options of a built-in mutator, `extends` and
 * settings. Names, and a preset that names one mutator twice once its `./` ids
 * are expanded, are checked when the plugin is registered; the other ids of its
 * presets when a preset is applied.
 *
 * @param value - Default export of a plugin package, or a plugin object.
 * @param namespace - Namespace the plugin is loaded under.
 * @returns The same value, typed as a plugin.
 * @throws Error - When the plugin does not have the shape of a plugin.
 */
export function validatePlugin(value: unknown, namespace: string): Plugin {
  let problem = getPluginProblem(value)
  if (problem !== null) {
    throw new Error(`Plugin "${namespace}" is invalid: ${problem}.`)
  }
  return value as Plugin
}

/**
 * Finds what is wrong with the shape of a mutator.
 *
 * @param value - Mutator to check.
 * @returns Description of the first problem, or null when there is none.
 */
function getMutatorProblem(value: unknown): string | null {
  if (!isRecord(value)) {
    return 'must be an object'
  }
  if (typeof value['create'] !== 'function') {
    return 'has no create function'
  }
  let { meta } = value
  if (!isRecord(meta) || typeof meta['description'] !== 'string') {
    return 'has no meta.description'
  }
  if (
    meta['defaultOptions'] !== undefined &&
    !isRecord(meta['defaultOptions'])
  ) {
    return 'has meta.defaultOptions that is not an object'
  }
  if (
    meta['validateOptions'] !== undefined &&
    typeof meta['validateOptions'] !== 'function'
  ) {
    return 'has meta.validateOptions that is not a function'
  }
  if (
    meta['countsForSolitary'] !== undefined &&
    typeof meta['countsForSolitary'] !== 'boolean'
  ) {
    return 'has meta.countsForSolitary that is not true or false'
  }
  let { url } = meta
  if (url !== undefined && typeof url !== 'string') {
    return 'has meta.url that is not a string'
  }
  if (typeof url === 'string' && !isWebAddress(url)) {
    return 'has meta.url that is not an http or https address'
  }
  return null
}

/**
 * Finds what is wrong with the shape of a preset.
 *
 * @param value - Preset to check.
 * @returns Description of the first problem, or null when there is none.
 */
function getPresetProblem(value: unknown): string | null {
  if (!isRecord(value)) {
    return 'must be an object'
  }
  if (typeof value['description'] !== 'string') {
    return 'has no description'
  }
  if (!isRecord(value['mutators'])) {
    return 'has "mutators" that is not an object'
  }
  let mutatorSettings = Object.entries(value['mutators'])
  for (let [id, setting] of mutatorSettings) {
    if (!isMutatorSetting(setting)) {
      return `has an invalid setting for "${id}": use "on", "off" or ["on", options]`
    }
    let problem = getOptionsProblem(id, setting)
    if (problem !== null) {
      return `has invalid options for "${id}": ${problem}`
    }
  }
  let extended = value['extends']
  if (
    extended !== undefined &&
    (!Array.isArray(extended) || extended.some(id => typeof id !== 'string'))
  ) {
    return 'has "extends" that is not a list of preset ids'
  }
  if (value['settings'] !== undefined) {
    let problem = getSettingsProblem(value['settings'])
    if (problem !== null) {
      return `has invalid settings: ${problem}`
    }
  }
  return null
}

/**
 * Finds what is wrong with the shape of a plugin.
 *
 * @param value - Plugin to check.
 * @returns Description of the first problem, or null when there is none.
 */
function getPluginProblem(value: unknown): string | null {
  if (!isRecord(value)) {
    return 'it must be an object'
  }
  if (!isRecord(value['mutators'])) {
    return '"mutators" must be an object'
  }
  let mutators = Object.entries(value['mutators'])
  for (let [name, mutator] of mutators) {
    let problem = getMutatorProblem(mutator)
    if (problem !== null) {
      return `mutator "${name}" ${problem}`
    }
  }
  if (value['version'] !== undefined && typeof value['version'] !== 'string') {
    return '"version" must be a string'
  }
  let rulesProblem = getSkipRulesProblem(value['skipRules'])
  if (rulesProblem !== null) {
    return rulesProblem
  }
  if (value['presets'] === undefined) {
    return null
  }
  if (!isRecord(value['presets'])) {
    return '"presets" must be an object'
  }
  let presets = Object.entries(value['presets'])
  for (let [name, preset] of presets) {
    let problem = getPresetProblem(preset)
    if (problem !== null) {
      return `preset "${name}" ${problem}`
    }
  }
  return null
}

/**
 * Finds what is wrong with the shape of the skip rules of a plugin.
 *
 * @param value - Skip rules to check, or undefined when the plugin has none.
 * @returns Description of the first problem, or null when there is none.
 */
function getSkipRulesProblem(value: unknown): string | null {
  if (value === undefined) {
    return null
  }
  if (!isRecord(value)) {
    return '"skipRules" must be an object'
  }
  for (let [name, rule] of Object.entries(value)) {
    if (!isRecord(rule)) {
      return `skip rule "${name}" must be an object`
    }
    let { category } = rule
    if (
      typeof category !== 'string' ||
      !Object.hasOwn(SKIP_CATEGORIES, category)
    ) {
      return `skip rule "${name}" has an invalid category: use "equivalent", "noise", "timeout", "owned", "subsumed", "duplicate" or "invalid"`
    }
    if (typeof rule['heuristic'] !== 'boolean') {
      return `skip rule "${name}" has heuristic that is not true or false`
    }
  }
  return null
}

/**
 * Tells whether a text is an absolute `http` or `https` URL written in full, so
 * that a report can link to it as it is: with `//` after the scheme, a host
 * right after it, and no spaces or backslashes. Forms that a URL parser
 * repairs, such as `https:example.com`, `https:///example.com` or
 * `https://example.com\swap`, do not count.
 *
 * @param text - Text to check.
 * @returns Whether the text is such a URL.
 */
function isWebAddress(text: string): boolean {
  if (!WEB_ADDRESS_PATTERN.test(text)) {
    return false
  }
  try {
    let { host } = new URL(text)
    return host !== ''
  } catch {
    return false
  }
}
