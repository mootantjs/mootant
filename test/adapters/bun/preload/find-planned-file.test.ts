import { describe, expect, it } from 'vitest'

import { findPlannedFile } from '../../../../adapters/bun/preload/find-planned-file'

describe('findPlannedFile', () => {
  it.each([
    ['/p/a.ts', '/p/a.ts'],
    ['/p/a.ts?fresh=1', '/p/a.ts'],
    ['/p/a.ts?fresh=0.5&.ts', '/p/a.ts'],
    ['/p/a.ts?rawest', '/p/a.ts'],
    ['/p/a.ts?', '/p/a.ts'],
    ['/p/what?.ts', '/p/what?.ts'],
    ['/p/a.ts?raw', null],
    ['/p/a.ts?url', null],
    ['/p/a.ts?worker=2', '/p/a.ts'],
    ['/p/a.ts?t=1&raw=1', '/p/a.ts'],
    ['/p/a.ts?t=1&inline', '/p/a.ts'],
    ['/p/a.ts?t=1&worker', null],
    ['/p/a.ts?worker&url', null],
    ['/p/a.ts?sharedworker', null],
    ['/p/b.ts', null],
    ['/p/b.ts?fresh=1', null],
    ['own:/p/a.ts', null],
    ['node:fs', null],
  ])('finds in the id %s the file %s', (id, file) => {
    let planned = new Set(['/p/what?.ts', '/p/a.ts'])

    expect(findPlannedFile(id, name => planned.has(name))).toBe(file)
  })
})
