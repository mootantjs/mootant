import { writeFile, mkdir, rm } from 'node:fs/promises'
import { setTimeout } from 'node:timers/promises'
import path from 'node:path'
import { vi } from 'vitest'

/**
 * Adds two test files to a project, each with a module of its own, that look
 * for a file with `require.resolve` and neither read nor load it. They check
 * what their module gives only once the file they look for came or went:
 * `data/gone.json` is there at first, `new` in the root is not. Both also look
 * for a file that never comes in the directory for temporary files, where
 * mootant makes a directory in every run. `TMPDIR` leads into the project for
 * that, as no change counts in a directory that holds the project.
 *
 * @param root - Root of the project.
 * @param runner - Module that gives `it` to ES modules, or null for CommonJS
 *   with a global one.
 * @returns The modules to mutate, relative to the root, and what removes the
 *   first file and adds the second as `new.json`.
 */
export async function writeLookingTests(
  root: string,
  runner: string | null,
): Promise<{ swap(): Promise<void>; paths: string[] }> {
  let data = path.join(root, 'data')
  let temporary = path.join(root, 'temporary')
  await Promise.all([mkdir(data), mkdir(temporary)])
  vi.stubEnv('TMPDIR', temporary)
  await writeFile(path.join(data, 'gone.json'), '{}\n')
  let looks = { gone: ['data/gone.json', '!there'], new: ['new', 'there'] }
  await Promise.all(
    Object.entries(looks).flatMap(([name, [file, strict]]) => [
      writeFile(
        path.join(root, `src/${name}.js`),
        `${runner === null ? 'exports.' : 'export let '}value = () => 1 + 2\n`,
      ),
      writeFile(
        path.join(
          root,
          `test/${name}.test.${runner === 'vitest' ? 'ts' : 'js'}`,
        ),
        `${
          runner === null ?
            `let assert = require('node:assert')
let { value } = require('../src/${name}.js')
`
          : `import { it } from '${runner}'
import { createRequire } from 'node:module'
import assert from 'node:assert'
import { value } from '../src/${name}.js'
let require = createRequire(import.meta.url)
`
        }let there = true
try {
  require.resolve('../${file}')
} catch {
  there = false
}
try {
  require.resolve('../temporary/missing')
} catch {}
it('gives three', () => {
  let given = value()
  if (${strict}) {
    assert.strictEqual(given, 3)
  }
})
`,
      ),
    ]),
  )
  /**
   * Files modified in the millisecond a run starts count as changed during it.
   */
  await setTimeout(5)
  return {
    swap: async () => {
      await rm(path.join(data, 'gone.json'))
      await writeFile(path.join(root, 'new.json'), '{}\n')
      await setTimeout(5)
    },
    paths: ['src/gone.js', 'src/new.js'],
  }
}
