import { describe, expect, it, vi } from 'vitest'

import { addLinkedFiles } from '../../../adapters/shared/add-linked-files'

describe('addLinkedFiles', () => {
  it('adds the files that the files link to, and those that these link to, each once', () => {
    let links: Record<string, string[]> = {
      '/a.json': ['/base.json', '/b.json'],
      '/b.json': ['/base.json', '/a.json'],
      '/base.json': ['/root.json'],
    }
    let read = vi.fn((file: string) => links[file] ?? [])
    let files = ['/a.json', '/c.json']
    addLinkedFiles(files, read)

    expect(files).toStrictEqual([
      '/a.json',
      '/c.json',
      '/base.json',
      '/b.json',
      '/root.json',
    ])
    expect(read).toHaveBeenCalledTimes(5)
  })
})
