import { describe, expect, it, vi } from 'vitest'
import { readFile } from 'node:fs/promises'

import type { PresetSettings } from '../../../types/config/preset-settings'
import type { ActiveMutator } from '../../../types/mutator/active-mutator'
import type { ChangedLines } from '../../../types/git/changed-lines'

import { loadSvelteCompiler } from '../../../core/parser/load-svelte-compiler'
import { installFakeFileSystem } from '../../helpers/install-fake-file-system'
import { listFileMutants } from '../../../core/files/list-file-mutants'
import { prepareRun } from '../../../core/config/prepare-run'

vi.mock(import('node:fs/promises'), () => ({
  realpath: vi.fn(),
  readFile: vi.fn(),
  readdir: vi.fn(),
  stat: vi.fn(),
}))

vi.mock(
  import('../../../core/parser/load-svelte-compiler'),
  async importOriginal => {
    let original = await importOriginal()
    return { loadSvelteCompiler: vi.fn(original.loadSvelteCompiler) }
  },
)

vi.mock(import('../../../core/config/load-config'), () => ({
  loadConfig: vi.fn().mockResolvedValue(null),
}))

/**
 * Lists the mutants of `/repo/src` as a run from `/repo` would, with settings
 * over those of its preset.
 *
 * @param settings - Settings that differ from those of the preset.
 * @param changed - Changed files, for a listing that needs no other.
 * @param added - Mutators turned on after those of the preset.
 * @returns Mutants of every file and warnings of the listing.
 */
async function listSource(
  settings: Partial<PresetSettings> = {},
  changed?: ChangedLines['files'],
  added: ActiveMutator[] = [],
): ReturnType<typeof listFileMutants> {
  let setup = await prepareRun({ cwd: '/repo' })
  return listFileMutants({
    settings: { ...setup.settings, ...settings },
    mutators: [...setup.mutators, ...added],
    knownMutatorIds: setup.knownMutatorIds,
    paths: ['src'],
    skipped: false,
    root: '/repo',
    cwd: '/repo',
    changed,
  })
}

describe('listFileMutants', () => {
  it('lists the mutants of every file with its real path', async () => {
    installFakeFileSystem({
      '/repo/src/b.ts': 'let y = 2 + 3',
      '/repo/src/a.ts': 'let x = 1',
    })

    let listed = await listSource()

    expect(listed.diagnostics).toStrictEqual([])
    expect(
      listed.files.map(file => [
        file.file,
        file.absolute,
        file.mutants.length > 0,
      ]),
    ).toStrictEqual([
      ['src/a.ts', '/repo/src/a.ts', true],
      ['src/b.ts', '/repo/src/b.ts', true],
    ])
  })
  it.each([
    {
      scopes: [null, '<template>'],
      name: 'mutates templates',
      templates: true,
    },
    { name: 'leaves templates alone', templates: false, scopes: [null] },
  ])(
    '$name of Svelte components by the setting',
    async ({ templates, scopes }) => {
      installFakeFileSystem({
        '/repo/src/a.svelte': '<script>x = 1</script>\n<p>{y + 2}</p>',
      })
      vi.mocked(loadSvelteCompiler).mockClear()

      let listed = await listSource({ templates })

      expect(listed.diagnostics).toStrictEqual([])
      expect([
        ...new Set(listed.files[0]!.mutants.map(mutant => mutant.scope)),
      ]).toStrictEqual(scopes)
      expect(loadSvelteCompiler).toHaveBeenCalledTimes(templates ? 1 : 0)
    },
  )

  it('passes on the warnings about compilers that cannot be loaded', async () => {
    installFakeFileSystem({ '/repo/src/a.svelte': '<p>{y + 2}</p>' })
    vi.mocked(loadSvelteCompiler).mockResolvedValueOnce(null)

    let listed = await listSource()

    expect(listed.diagnostics.map(diagnostic => diagnostic.code)).toStrictEqual(
      ['template-skipped'],
    )
    expect(listed.files.flatMap(file => file.mutants)).toStrictEqual([])
  })

  it('reads Vue templates with their compiler', async () => {
    installFakeFileSystem({
      '/repo/src/a.vue': '<template>{{ y + 2 }}</template>',
    })

    let listed = await listSource()

    expect(listed.diagnostics).toStrictEqual([])
    expect(listed.files[0]!.mutants.map(mutant => mutant.scope)).toContain(
      '<template>',
    )
  })

  describe('with changed files', () => {
    it('reads and lists only the changed files of the paths', async () => {
      installFakeFileSystem({
        '/repo/src/c.ts': { kind: 'unreadable-file' },
        '/repo/other/d.ts': 'let z = 4 + 5',
        '/repo/src/b.ts': 'let y = 2 + 3',
        '/repo/src/a.ts': 'let x = 1 + 2',
      })
      vi.mocked(readFile).mockClear()

      let listed = await listSource(
        {},
        new Map([
          ['/repo/other/d.ts', new Set([1])],
          ['/repo/src/b.ts', new Set([1])],
        ]),
      )

      expect(listed.diagnostics).toStrictEqual([])
      expect(listed.files.map(file => file.file)).toStrictEqual(['src/b.ts'])
      expect(listed.files[0]!.mutants.length).toBeGreaterThan(0)
      expect(readFile).toHaveBeenCalledExactlyOnceWith('/repo/src/b.ts', 'utf8')
    })

    it('lists no file when none changed', async () => {
      installFakeFileSystem({ '/repo/src/a.ts': 'let x = 1 + 2' })

      await expect(listSource({}, new Map())).resolves.toStrictEqual({
        diagnostics: [],
        files: [],
      })
    })

    it('still rejects paths without source files', async () => {
      installFakeFileSystem({ '/repo/src/a.txt': 'text' })

      await expect(listSource({}, new Map())).rejects.toThrow(
        'No JavaScript or TypeScript files found in src.',
      )
    })

    it('lists every file when a component is listed, with the warning about its compiler', async () => {
      installFakeFileSystem({
        '/repo/src/a.svelte': '<p>{y + 2}</p>',
        '/repo/src/b.ts': 'let y = 2 + 3',
        '/repo/src/c.ts': 'let x = 1 + 2',
      })
      vi.mocked(loadSvelteCompiler).mockResolvedValueOnce(null)

      let listed = await listSource(
        {},
        new Map([['/repo/src/b.ts', new Set([1])]]),
      )

      expect(
        listed.diagnostics.map(diagnostic => diagnostic.code),
      ).toStrictEqual(['template-skipped'])
      expect(listed.files.map(file => file.file)).toStrictEqual([
        'src/a.svelte',
        'src/b.ts',
        'src/c.ts',
      ])
    })

    it('shows every file to the mutators of a plugin, in path order', async () => {
      installFakeFileSystem({
        '/repo/src/c.ts': 'let z = 4 + 5',
        '/repo/src/b.ts': 'let y = 2 + 3',
        '/repo/src/a.ts': 'let x = 1 + 2',
      })
      let seen: string[] = []

      let listed = await listSource(
        {},
        new Map([['/repo/src/b.ts', new Set([1])]]),
        [
          {
            mutator: {
              create(context) {
                seen.push(context.file)
                return {}
              },
              meta: { description: 'Records the files it sees.' },
            },
            id: 'audit/observe',
            options: {},
            rank: 1000,
          },
        ],
      )

      expect(seen).toStrictEqual(['src/a.ts', 'src/b.ts', 'src/c.ts'])
      expect(listed.files.map(file => file.file)).toStrictEqual(seen)
    })
  })
})
