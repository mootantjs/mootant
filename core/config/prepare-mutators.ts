import type { PresetSettings } from '../../types/config/preset-settings'
import type { ActiveMutator } from '../../types/mutator/active-mutator'
import type { Config } from '../../types/config/config'

import { createMutatorRegistry } from '../plugins/create-mutator-registry'
import { assertMutatorOptions } from '../plugins/assert-mutator-options'
import { getUnknownIdHint } from '../plugins/get-unknown-id-hint'
import { findClosestName } from '../text/find-closest-name'
import { validatePlugin } from '../plugins/validate-plugin'
import { resolvePreset } from '../plugins/resolve-preset'
import { compareCodeUnits } from '../compare-code-units'
import { corePlugin } from '../plugins/core-plugin'

/**
 * Mutators and settings of a run.
 */
export interface PreparedMutators {
  /**
   * Plugins of the configuration by their namespaces, each with its version, or
   * null when the plugin does not tell it.
   */
  plugins: Record<string, string | null>

  /**
   * Settings merged through the presets and the configuration, frozen.
   */
  settings: Readonly<PresetSettings>

  /**
   * Ids of every registered mutator, for the ignore comments.
   */
  knownMutatorIds: Set<string>

  /**
   * Mutators turned on, in rank order.
   */
  mutators: ActiveMutator[]
}

/**
 * Plugins, presets, mutator settings and settings that decide the mutators of a
 * run.
 */
interface MutatorConfig extends Pick<
  Config,
  'mutators' | 'settings' | 'plugins'
> {
  /**
   * Ids of the presets the run extends.
   */
  extends: string[]
}

/**
 * Id under which the preset of the run is registered; it is not kebab-case, so
 * no plugin preset can take it.
 */
const RUN_PRESET_ID = 'mootant:run'

/**
 * Prepares the mutators of a run: checks the plugins, registers them next to
 * the core plugin and resolves a preset made of the presets the run extends and
 * the mutator settings and settings of the configuration, which win. The error
 * about an unknown id tells when it starts with `./`, which only a plugin
 * writes, or names a namespace that no plugin is registered as (see
 * `getUnknownIdHint`). The options of the plugin mutators that end up on are
 * checked last, once each (see `assertMutatorOptions`), so those of a preset
 * that the configuration overrides are not checked.
 *
 * @param config - Plugins, presets, mutator settings and settings of the run.
 * @param origin - Where the mutator settings come from, as the messages about
 *   them name it, such as the path of the configuration file.
 * @returns Active mutators, settings, known mutator ids and plugins with their
 *   versions, sorted by namespace, of the run.
 * @throws Error - When a plugin is invalid, a preset or mutator id is unknown,
 *   or a mutator that is on rejects its options.
 */
export function prepareMutators(
  config: MutatorConfig,
  origin: string,
): PreparedMutators {
  let plugins = Object.fromEntries(
    Object.entries(config.plugins ?? {}).map(([namespace, plugin]) => [
      namespace,
      validatePlugin(plugin, namespace),
    ]),
  )
  let registry = createMutatorRegistry(corePlugin, plugins)
  for (let presetId of config.extends) {
    resolvePreset(registry, presetId)
  }
  let known = Array.from(registry.mutators.keys(), id => id).toSorted(
    compareCodeUnits,
  )
  if (config.mutators !== undefined) {
    for (let mutatorId of Object.keys(config.mutators)) {
      if (!registry.mutators.has(mutatorId)) {
        let closest = findClosestName(mutatorId, known)
        let suggestion = closest === null ? '' : ` Did you mean "${closest}"?`
        let hint = getUnknownIdHint(mutatorId, registry.namespaces)
        throw new Error(
          `Unknown mutator "${mutatorId}" in ${origin}.${hint}${suggestion}`,
        )
      }
    }
  }
  registry.presets.set(RUN_PRESET_ID, {
    description: 'Presets of the run with the settings of the configuration.',
    mutators: config.mutators ?? {},
    settings: config.settings ?? {},
    extends: config.extends,
  })
  let { mutators, settings, sources } = resolvePreset(registry, RUN_PRESET_ID)
  for (let active of mutators) {
    let presetId = sources.get(active.id)!
    assertMutatorOptions(
      active,
      presetId === RUN_PRESET_ID ? origin : `preset "${presetId}"`,
    )
  }
  return {
    plugins: Object.fromEntries(
      Object.keys(plugins)
        .toSorted(compareCodeUnits)
        .map(namespace => [namespace, plugins[namespace]!.version ?? null]),
    ),
    knownMutatorIds: new Set(known),
    mutators,
    settings,
  }
}
