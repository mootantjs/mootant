import { describe, expect, it } from 'vitest'
import path from 'node:path'

import { readPathKind } from '../../../adapters/node-test/read-path-kind'

describe('readPathKind', () => {
  it.each<[string, 'folder' | 'file' | null]>([
    [import.meta.filename, 'file'],
    [import.meta.dirname, 'folder'],
    [path.join(import.meta.dirname, 'missing'), null],
    [path.join(import.meta.filename, 'below'), null],
    [path.join(import.meta.dirname, 'x'.repeat(300)), null],
  ])('tells what %s leads to: %s', (file, kind) => {
    expect(readPathKind(file)).toBe(kind)
  })
})
