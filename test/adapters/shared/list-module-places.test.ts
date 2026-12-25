import { describe, expect, it } from 'vitest'
import path from 'node:path'

import { listModulePlaces } from '../../../adapters/shared/list-module-places'

/**
 * Directory that names start from.
 */
let directory = path.resolve('/p/test')

/**
 * Lists the paths that decide what a search from the directory gives.
 *
 * @param name - Name of the module.
 * @param file - What was found, or null.
 * @param search - What differs from a search that starts from the directory for
 *   a module that does not load.
 * @returns The paths.
 */
function list(
  name: string,
  file: string | null,
  search: Partial<Parameters<typeof listModulePlaces>[0]> = {},
): string[] {
  return listModulePlaces(
    {
      extensions: ['.js', '.json'],
      directories: [directory],
      owns: () => false,
      name,
      ...search,
    },
    file,
  )
}

/**
 * Makes paths absolute on the platform of the run.
 *
 * @param names - Paths with slashes.
 * @returns The paths.
 */
function resolve(...names: string[]): string[] {
  return names.map(name => path.resolve(name))
}

describe('listModulePlaces', () => {
  it('gives the file that was found, and nothing for a module of the runtime', () => {
    let file = path.resolve('/p/data.json')

    expect(list('../data', file)).toStrictEqual([file])
    expect(list('../data.json', file)).toStrictEqual([file])
    expect(list('fs', 'node:fs')).toStrictEqual([])
  })

  it('gives the manifest of the folder that a name gives, which chose the file in it', () => {
    let [file, manifest] = resolve('/p/data/main.js', '/p/data/package.json')

    expect(list('../data', file!)).toStrictEqual([file, manifest])
    expect(list('../data/', file!)).toStrictEqual([file, manifest])
    expect(list(path.resolve('/p/data'), file!)).toStrictEqual([file, manifest])
  })

  it('gives the path of a name too that leads elsewhere, as through a link', () => {
    let file = path.resolve('/p/data-2/main.js')

    expect(list('../data', file)).toStrictEqual([
      file,
      ...resolve(
        '/p/data',
        '/p/data.js',
        '/p/data.json',
        '/p/data/package.json',
      ),
    ])
  })

  it('takes a file whose name only starts like the one looked for as one elsewhere, as behind a link', () => {
    let file = path.resolve('/p/data.dev.json')

    expect(list('../data', file)).toStrictEqual([
      file,
      ...resolve(
        '/p/data',
        '/p/data.js',
        '/p/data.json',
        '/p/data/package.json',
      ),
    ])
  })

  it('gives nothing for a file that the code wrote itself, as in a new folder behind a link', () => {
    let [own, temporary] = resolve('/private/tmp/x1/a.js', '/tmp/x1/a')
    /**
     * Tells whether the code wrote a path.
     *
     * @param file - Absolute path.
     * @returns True for the own file alone.
     */
    function owns(file: string): boolean {
      return file === own
    }

    expect(list(temporary!, own!, { owns })).toStrictEqual([])
    expect(list(temporary!, own!, { loads: true, owns })).toStrictEqual([])
    expect(list('x1', own!, { owns })).toStrictEqual([])
    expect(list('../data.js', null, { owns })).toContain(
      path.resolve('/p/data.js'),
    )
  })

  it('gives of a module that loads only what does not count with it', () => {
    let [plain, inside, elsewhere] = resolve(
      '/p/data.json',
      '/p/data/main.js',
      '/q/data.json',
    )

    expect(list('../data', plain!, { loads: true })).toStrictEqual([])
    expect(list('../data', inside!, { loads: true })).toStrictEqual(
      resolve('/p/data/package.json'),
    )
    expect(list('../data', elsewhere!, { loads: true })).toStrictEqual(
      resolve('/p/data', '/p/data.js', '/p/data.json', '/p/data/package.json'),
    )
    expect(list('@p/core', inside!, { loads: true })).toStrictEqual([])
    expect(list('../data', null, { loads: true })).toStrictEqual([])
    expect(list('fs', 'node:fs', { loads: true })).toStrictEqual([])
  })

  it('gives the manifests of the folders above a file that the name of a package gave', () => {
    let file = path.resolve('/p/core/src/main.ts')
    let manifests = ['/p/core/src', '/p/core', '/p', '/'].map(folder =>
      path.resolve(folder, 'package.json'),
    )

    expect(list('@p/core', file)).toStrictEqual([file, ...manifests])
    expect(list('#main', file)).toStrictEqual([file, ...manifests])
  })

  it('gives the path of a missing file from each directory, alone and with each extension', () => {
    expect(
      list('../data', null, {
        directories: [directory, path.resolve('/q/a')],
      }),
    ).toStrictEqual(
      resolve(
        '/p/data',
        '/p/data.js',
        '/p/data.json',
        '/p/data/package.json',
        '/q/data',
        '/q/data.js',
        '/q/data.json',
        '/q/data/package.json',
      ),
    )
    expect(list(path.resolve('/r/data'), null)).toStrictEqual(
      resolve('/r/data', '/r/data.js', '/r/data.json', '/r/data/package.json'),
    )
  })

  it('leaves out a missing package', () => {
    expect(list('left-pad', null)).toStrictEqual([])
    expect(list('#own', null)).toStrictEqual([])
  })
})
