/**
 * Tells whether a mutator id names a mutator of a plugin, such as
 * `react/effect-dependencies`, rather than a built-in one: a plugin's mutators
 * are registered under its namespace and a slash.
 *
 * @param id - Id of a registered mutator.
 * @returns Whether a plugin provides the mutator.
 */
export function isPluginMutator(id: string): boolean {
  return id.includes('/')
}
