import { describe, expect, it } from 'vitest'
import path from 'node:path'

import { readFolder } from '../../../adapters/node-test/read-folder'

describe('readFolder', () => {
  it('lists what a folder holds, and nothing for one that cannot be read', () => {
    let own = readFolder(import.meta.dirname).filter(
      entry => entry.name === path.basename(import.meta.filename),
    )

    expect(own.map(entry => entry.isFile())).toStrictEqual([true])
    expect(readFolder(import.meta.filename)).toStrictEqual([])
  })
})
