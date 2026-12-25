/**
 * Gives the start of a test file that can load a source past mootant with
 * `loadPast()`: a plugin of the test file gives its text under a namespace of
 * its own.
 *
 * @param file - Path of the source from the folder of the test file.
 * @returns Text for the start of the test file.
 */
export function loadPastMootant(file: string): string {
  return `import { plugin } from 'bun'
plugin({
  setup(build) {
    build.onResolve({ filter: /^own:/ }, ({ path }) => ({
      path: path.slice('own:'.length),
      namespace: 'own',
    }))
    build.onLoad({ namespace: 'own', filter: /./ }, async ({ path }) => ({
      contents: await Bun.file(path).text(),
      loader: 'ts',
    }))
  },
  name: 'own',
})
let loadPast = () => import(\`own:\${import.meta.dir}/${file}\`)
`
}
