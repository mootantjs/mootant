import { isMutatorId } from './is-mutator-id'

/**
 * Words why an id that names no mutator or preset may be wrong, to follow the
 * message about it. An id that starts with `./` names a mutator or a preset of
 * the plugin that writes it, which only a plugin does (see
 * `resolveRelativeId`). An id of the form `namespace/name` whose namespace no
 * plugin is registered as, such as `react/effect-dependencies` when the plugin
 * is registered as `r`, gets that namespace.
 *
 * @param id - Unknown id of a mutator or a preset.
 * @param namespaces - Namespaces of the registered plugins.
 * @returns The hint with a leading space, or an empty string when neither
 *   applies.
 */
export function getUnknownIdHint(
  id: string,
  namespaces: ReadonlySet<string>,
): string {
  if (id.startsWith('./')) {
    return ' Only a plugin names its own mutators and presets with "./"; use the full id.'
  }
  let slash = id.indexOf('/')
  let namespace = id.slice(0, slash)
  if (slash === -1 || !isMutatorId(id) || namespaces.has(namespace)) {
    return ''
  }
  return ` No plugin is registered as "${namespace}".`
}
