import type { RegisteredSkipRule } from '../../types/mutant/registered-skip-rule'
import type { RegisteredMutator } from '../../types/mutator/registered-mutator'
import type { MutatorRegistry } from '../../types/mutator/mutator-registry'
import type { MutatorSetting } from '../../types/mutator/mutator-setting'
import type { Plugin } from '../../types/config/plugin'
import type { Preset } from '../../types/config/preset'

import { resolveRelativeId } from './resolve-relative-id'
import { compareCodeUnits } from '../compare-code-units'
import { isKebabCaseName } from './is-kebab-case-name'

/**
 * Collects the mutators and presets of the core plugin and of the namespaced
 * plugins under their full ids. Mutators are ranked in canonical order: core
 * mutators by name, then the plugins by namespace and the mutators of each
 * plugin by name, so the order of object keys in plugin files never matters.
 * Every mutator of a namespaced plugin gets the skip rules of its plugin, keyed
 * by name, each with its full id; a built-in mutator gets none. A preset is
 * stored as a copy in which the ids that its plugin writes with `./`, the keys
 * of its mutators and its `extends`, are full ids of that plugin (see
 * `resolveRelativeId`), so the preset works under any namespace.
 *
 * @param core - Plugin of the built-in mutators and presets, without a
 *   namespace.
 * @param plugins - Other plugins keyed by the namespace that prefixes their
 *   ids.
 * @returns Mutators in rank order, presets keyed by full id, and the
 *   namespaces.
 * @throws Error - When a namespace, mutator name, preset name or skip rule name
 *   is not kebab-case, or when two keys of the mutators of a preset name one
 *   mutator.
 */
export function createMutatorRegistry(
  core: Plugin,
  plugins: Record<string, Plugin>,
): MutatorRegistry {
  let registry: MutatorRegistry = {
    namespaces: new Set(),
    mutators: new Map(),
    presets: new Map(),
  }
  registerPlugin(registry, core, null)
  for (let namespace of Object.keys(plugins).toSorted(compareCodeUnits)) {
    if (!isKebabCaseName(namespace)) {
      throw new Error(`Plugin namespace "${namespace}" is not kebab-case.`)
    }
    registry.namespaces.add(namespace)
    registerPlugin(registry, plugins[namespace]!, namespace)
  }
  return registry
}

/**
 * Adds the mutators of one plugin in name order, ranked after the mutators
 * already registered, with the skip rules of a namespaced plugin, and its
 * presets.
 *
 * @param registry - Registry being filled.
 * @param plugin - Plugin to add.
 * @param namespace - Namespace of the plugin, or null for the core plugin.
 * @throws Error - When a mutator name, preset name or skip rule name is not
 *   kebab-case, or when two keys of the mutators of a preset name one mutator.
 */
function registerPlugin(
  registry: MutatorRegistry,
  plugin: Plugin,
  namespace: string | null,
): void {
  let owner = namespace === null ? 'the core plugin' : `plugin "${namespace}"`
  let prefix = namespace === null ? '' : `${namespace}/`
  let skipRules = new Map<string, RegisteredSkipRule>()
  let rules = plugin.skipRules ?? {}

  for (let name of Object.keys(rules).toSorted(compareCodeUnits)) {
    if (!isKebabCaseName(name)) {
      throw new Error(`Skip rule name "${name}" in ${owner} is not kebab-case.`)
    }
    let { heuristic, category } = rules[name]!
    skipRules.set(name, { id: `${prefix}${name}`, heuristic, category })
  }

  for (let name of Object.keys(plugin.mutators).toSorted(compareCodeUnits)) {
    if (!isKebabCaseName(name)) {
      throw new Error(`Mutator name "${name}" in ${owner} is not kebab-case.`)
    }
    let registered: RegisteredMutator = {
      ...(namespace !== null && { skipRules }),
      mutator: plugin.mutators[name]!,
      rank: registry.mutators.size,
      id: `${prefix}${name}`,
    }
    registry.mutators.set(registered.id, registered)
  }

  if (plugin.presets) {
    for (let [name, preset] of Object.entries(plugin.presets)) {
      if (!isKebabCaseName(name)) {
        throw new Error(`Preset name "${name}" in ${owner} is not kebab-case.`)
      }
      let id = `${prefix}${name}`
      registry.presets.set(id, resolvePresetIds(preset, id, owner))
    }
  }
}

/**
 * Copies a preset with the ids its plugin writes with `./`, the keys of its
 * mutators and its `extends`, turned into full ids of the plugin.
 *
 * @param preset - Preset as the plugin declares it.
 * @param id - Full id of the preset.
 * @param owner - Plugin of the preset, as errors name it.
 * @returns The copy, with every other field of the preset.
 * @throws Error - When two keys of its mutators name one mutator.
 */
function resolvePresetIds(preset: Preset, id: string, owner: string): Preset {
  let mutators = new Map<string, MutatorSetting>()
  for (let [mutatorId, setting] of Object.entries(preset.mutators)) {
    let full = resolveRelativeId(mutatorId, id)
    if (mutators.has(full)) {
      let name = id.slice(id.lastIndexOf('/') + 1)
      throw new Error(
        `Preset "${name}" in ${owner} names mutator "${full}" twice.`,
      )
    }
    mutators.set(full, setting)
  }
  return {
    ...preset,
    mutators: Object.fromEntries(mutators),
    ...(preset.extends && {
      extends: preset.extends.map(extended => resolveRelativeId(extended, id)),
    }),
  }
}
