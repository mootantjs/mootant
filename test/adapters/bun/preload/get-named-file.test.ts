import { describe, expect, it } from 'vitest'
import { pathToFileURL } from 'node:url'
import path from 'node:path'

import { getNamedFile } from '../../../../adapters/bun/preload/get-named-file'

/**
 * Bytes of a text around a path.
 */
let bytes = Buffer.from('[data/a.txt]')

describe('getNamedFile', () => {
  it.each<[string, unknown]>([
    ['a path from the working directory', 'data/a.txt'],
    ['an absolute path', path.resolve('data/a.txt')],
    ['a file URL', pathToFileURL(path.resolve('data/a.txt'))],
    ['the bytes of a path', Buffer.from('data/a.txt')],
    ['a part of the bytes of a text', bytes.subarray(1, -1)],
    ['a file of Bun', { name: 'data/a.txt', size: 1 }],
  ])('finds the file that %s names', (_what, given) => {
    expect(getNamedFile(given)).toBe(path.resolve('data/a.txt'))
  })

  it('takes a text that starts with file: for a path, as Bun does', () => {
    expect(getNamedFile('file:a.txt')).toBe(path.resolve('file:a.txt'))
  })

  it.each<[string, unknown]>([
    ['a descriptor', 3],
    ['nothing', undefined],
    ['null', null],
    ['a blob without a name', { size: 1 }],
    ['a file in memory, whose name is no path', new File(['a'], 'a.txt')],
    ['a file of S3, whose name is a key', { name: 'a.txt', bucket: 'b' }],
    ['a URL that leads to no file', new URL('https://example.com/a.txt')],
  ])('finds no file for %s', (_what, given) => {
    expect(getNamedFile(given)).toBeNull()
  })
})
