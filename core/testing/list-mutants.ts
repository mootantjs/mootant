import type { ListMutantsOptions } from '../../types/testing/list-mutants-options'
import type { ListMutantsResult } from '../../types/testing/list-mutants-result'

import { loadTemplateCompilers } from '../parser/load-template-compilers'
import { createListingResult } from './create-listing-result'
import { assertHostedMutants } from './assert-hosted-mutants'
import { generateListing } from './generate-listing'
import { prepareListing } from './prepare-listing'

/**
 * Lists the mutants of a snippet as `mootant list` lists a file of a project,
 * in this process and without a configuration file, to test a mutator or a
 * plugin. It checks the options as a configuration file and its plugins,
 * resolves the presets with the mutator settings and settings over them, reads
 * the template of a Svelte or Vue component with the compiler that resolves
 * from the working directory, and applies the ignore comments, the checks of
 * the texts of plugin mutators, the skips, the solitary rule and deduplication.
 * It also hosts the mutants as `mootant run` does, with the compiler of the
 * component whatever the `templates` setting says, since a mutant that cannot
 * be hosted leaves every mutant of its file untested. The promise rejects on
 * any error that `mootant list` reports and when a mutant cannot be hosted. As
 * in `mootant list`, with the `templates` setting on, a template that does not
 * parse or whose compiler cannot be loaded is not mutated, with a
 * `template-skipped` warning; with it off, no template is read and nothing is
 * warned.
 *
 * @example
 *
 * ```ts
 * import { listMutants } from 'mootant/testing'
 *
 * let { mutants } = await listMutants({
 *   mutators: { 'react/effect-dependencies': 'on' },
 *   code: 'useEffect(connect, [roomId])',
 *   plugins: { react },
 *   filename: 'example.tsx',
 * })
 * ```
 *
 * @param options - Snippet, its name, and the plugins, presets, mutator
 *   settings and settings to list it with.
 * @returns Mutants, ignored mutants, warnings and, on request, skipped
 *   candidates of the snippet.
 * @throws Error - When an option is unknown or invalid, the options give
 *   neither `mutators` nor `extends`, a plugin is invalid, a preset or mutator
 *   id is unknown, the snippet does not parse, a mutator fails or returns a
 *   text that cannot replace its node, or a mutant cannot be hosted.
 */
export async function listMutants(
  options: ListMutantsOptions,
): Promise<ListMutantsResult> {
  let prepared = prepareListing(options)
  let loaded = await loadTemplateCompilers(
    [prepared.filename],
    { templates: true },
    process.cwd(),
  )
  let listing = generateListing(prepared, loaded)
  assertHostedMutants(
    {
      mutants: listing.mutants,
      file: prepared.filename,
      source: prepared.code,
    },
    loaded.compilers,
  )
  return createListingResult(listing, prepared)
}
