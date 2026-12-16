/**
 * Turns an id that a plugin writes with `./` into a full id of its own plugin:
 * `./no-await` becomes `acme/no-await` when the plugin is registered as `acme`,
 * and `no-await` in the core plugin. A plugin writes such ids in its presets,
 * for its mutators and presets, and its mutators write them in `isEnabled`,
 * `isActive` and the `by` of a skip, so the plugin works under any namespace.
 * Any other id is kept as a full id.
 *
 * @param id - Id as the plugin writes it.
 * @param owner - Full id of the preset or mutator that writes it, which gives
 *   the namespace.
 * @returns The full id.
 */
export function resolveRelativeId(id: string, owner: string): string {
  if (!id.startsWith('./')) {
    return id
  }
  return `${owner.slice(0, owner.lastIndexOf('/') + 1)}${id.slice(2)}`
}
