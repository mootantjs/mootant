import type { TestProject } from 'vitest/node'
import type { Plugin } from 'vitest/config'

import type { AdapterContext } from '../../types/adapter/adapter-context'
import type { VitestSessionState } from './types/vitest-session-state'

import { resolveSwitchedText } from '../../core/instrument/resolve-switched-text'
import { addPluginToProjects } from './add-plugin-to-projects'
import { indexSwitchedFiles } from './index-switched-files'
import { getSwitchablePath } from './get-switchable-path'
import { configureProject } from './configure-project'
import { getFileKey } from './get-file-key'

/**
 * Text that may be a call of `import.meta.glob`: `import.meta` with its `glob`,
 * or with a type, a bracket or a comment in front of the word.
 */
const GLOB = /\bimport\.meta(?:\s*\.\s*glob\b|(?!\s*\.)[\s\S]+?\bglob\b)/u

/**
 * Text for which Vite writes such a call itself: an `import()` or a `new URL()`
 * of a template with a value in it, maybe with comments before it.
 */
const TEMPLATE_PATH =
  /\b(?:URL|import)\s*\((?:\s|\/\/.*[\n\r]|\/\*[^*]*\*+(?:[^*/][^*]*\*+)*\/)*`[^`]*\$\{/u

/**
 * Text that may be a call of `Object.keys` for what `import.meta.glob` finds:
 * `keys`, then only brackets, comments and a type, and right after them the
 * call.
 */
const GLOBBED_NAMES =
  /\bkeys\b(?:[\s"'(.?\]]|\/\/.*[\n\r]|\/\*[^*]*\*+(?:[^*/][^*]*\*+)*\/)*(?:<[\s\S]*?)?\bimport\.meta(?:\s*\.\s*glob\b|(?!\s*\.)[\s\S]+?\bglob\b)/u

/**
 * Creates the Vite plugin of a session. Before other transforms, those of
 * plugins with `enforce: 'pre'` included, it replaces the text of every
 * switched file with the switched text, as long as the loaded text is the one
 * mootant listed mutants from; it records which files it served and which it
 * found changed. Virtual modules and ids with a query, such as `?raw`, are left
 * as they are, except the external script of a Vue component. Vue and Svelte
 * components are switched before their framework plugin compiles them. Modules
 * that call `import.meta.glob`, or for whose dynamic paths Vite does, are
 * recorded, with whether they may take only the names of the files it finds: of
 * `Object.keys(import.meta.glob('./*.json'))` Vite keeps the names alone and
 * links no file to the module, however the source is formatted. Each Vitest
 * project is configured for mootant's runner when Vitest starts. As the root
 * Vite server starts (`configureServer`), the plugin adds itself without that
 * hook to the configuration of every project with a Vite server of its own
 * (`addPluginToProjects`).
 *
 * @param context - Context of the session; its files are read on first use.
 * @param state - Session state shared with the plugin.
 * @returns Vite plugin named `mootant`.
 */
export function createMootantPlugin(
  context: AdapterContext,
  state: VitestSessionState,
): Plugin {
  let plugin: Plugin = {
    transform: {
      handler(code, id) {
        if (GLOB.test(code) || TEMPLATE_PATH.test(code)) {
          state.globs.set(id, GLOBBED_NAMES.test(code))
        }
        let file = getSwitchablePath(id)
        if (file === null || !state.instrumented) {
          return null
        }
        state.files ??= indexSwitchedFiles(context.files, state)
        let entry = state.files.get(getFileKey(file, state.keys))
        if (entry === undefined) {
          return null
        }
        state.served.add(entry.file)
        let switched = resolveSwitchedText(entry, code)
        if (switched === null) {
          state.mismatched.add(entry.file)
          return null
        }
        return { code: switched, map: null }
      },
      order: 'pre',
    },
    configureVitest({ project }: { project: TestProject }) {
      state.reached.add(project)
      configureProject(project, state)
    },
    name: 'mootant',
    enforce: 'pre',
  }
  return {
    ...plugin,
    configureServer(server) {
      addPluginToProjects(server.config, plugin)
    },
  }
}
