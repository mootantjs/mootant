import * as svelte from 'svelte/compiler'
import * as vue from '@vue/compiler-dom'

import type { MutatorSetting } from '../../types/mutator/mutator-setting'
import type { PresetSettings } from '../../types/config/preset-settings'
import type { FileMutants } from '../../types/mutant/file-mutants'

import { generateListing } from '../../core/testing/generate-listing'
import { prepareListing } from '../../core/testing/prepare-listing'

/**
 * How a test run differs from the `recommended` preset on `example.ts`.
 */
export interface MutatorSetup {
  /**
   * Mutator settings over those of the preset, such as `'off'` or options.
   */
  mutators?: Record<string, MutatorSetting>

  /**
   * Preset settings over those of the preset, such as `timeouts`.
   */
  settings?: Partial<PresetSettings>

  /**
   * Id of the preset the run extends; `recommended` when omitted.
   */
  preset?: string

  /**
   * File name of the snippet, whose extension selects the language;
   * `example.ts` when omitted.
   */
  file?: string
}

/**
 * Runs the whole pipeline with every built-in mutator over a snippet, as
 * `mootant list --skipped` would, and returns the mutants and the skipped
 * candidates of the run with their offsets, so a property test can apply and
 * execute each of them. The setup and the snippet get the checks of
 * `listMutants` (see `prepareListing` and `generateListing`). Svelte and Vue
 * templates are read with the compilers of the repository unless the
 * `templates` setting is off.
 *
 * @param source - Text of the snippet.
 * @param setup - Preset, mutator settings, preset settings and file name of the
 *   run.
 * @returns Mutants and skipped candidates of the snippet in canonical order.
 * @throws Error - When the setup is invalid, the snippet does not parse, or a
 *   mutator fails or returns a text that cannot replace its node.
 */
export function generateCandidates(
  source: string,
  setup: MutatorSetup = {},
): Omit<FileMutants, 'absolute'> {
  let listing = prepareListing({
    extends: [setup.preset ?? 'recommended'],
    filename: setup.file ?? 'example.ts',
    mutators: setup.mutators,
    settings: setup.settings,
    skipped: true,
    code: source,
  })
  return generateListing(listing, {
    compilers: { svelte, vue },
    diagnostics: [],
  })
}
