/* Cspell:words mksh */

import { afterEach, describe, expect, it, vi } from 'vitest'
import { realpathSync } from 'node:fs'

import { getShellRules } from '../../../adapters/node-test/get-shell-rules'

vi.mock(import('node:fs'), async importOriginal => {
  let actual = await importOriginal()
  return { ...actual, realpathSync: vi.fn(actual.realpathSync) as never }
})

/**
 * Makes paths of the system lead where the test says, and all others nowhere.
 *
 * @param links - Real paths by path.
 */
function setLinks(links: Record<string, string>): void {
  vi.mocked(realpathSync).mockImplementation(file => {
    let real = links[String(file)]
    if (real === undefined) {
      throw new Error('ENOENT')
    }
    return real
  })
}

describe('getShellRules', () => {
  afterEach(() => {
    vi.mocked(realpathSync).mockReset()
  })

  it.each([
    ['/usr/local/bin/mksh', true],
    ['/bin/busybox', false],
    ['bash.exe', true],
    ['/bin/bash', true],
    ['dash', false],
    ['bash', true],
    ['ash', false],
    ['ksh', true],
  ])('knows %s by its name', (shell, braces) => {
    expect(getShellRules(shell)).toStrictEqual({ globs: 'posix', braces })
  })

  it.each(['yarn', 'bun'])(
    'reads globs at any depth, with lists in them, for the shell %s',
    shell => {
      expect(getShellRules(shell)).toStrictEqual({
        globs: 'deep',
        braces: false,
      })
    },
  )

  it.each(['cmd.exe', 'CMD', '/c/windows/cmd.exe'])(
    'leaves globs and lists to the command for %s',
    shell => {
      expect(getShellRules(shell)).toStrictEqual({
        globs: 'none',
        braces: false,
      })
    },
  )

  it.each(['./tools/bash', 'tools/dash', '/opt/tools/sh', 'zsh', 'toString'])(
    'does not know %s',
    shell => {
      expect(getShellRules(shell)).toStrictEqual({ braces: null, globs: null })
    },
  )

  it.each<[string, Record<string, string>, boolean | null]>([
    ['macOS', { '/private/var/select/sh': '/bin/bash' }, true],
    ['Debian', { '/bin/sh': '/usr/bin/dash' }, false],
    ['Alpine', { '/bin/sh': '/bin/busybox' }, false],
    ['Fedora', { '/bin/sh': '/usr/bin/bash' }, true],
    ['FreeBSD', { '/bin/sh': '/bin/sh' }, null],
    ['a system without it', {}, null],
  ])('reads sh as the shell that %s has behind it', (_, links, braces) => {
    setLinks(links)

    expect(getShellRules('sh')).toStrictEqual({ globs: 'posix', braces })
    expect(getShellRules('/bin/sh')).toStrictEqual({ globs: 'posix', braces })
  })
})
