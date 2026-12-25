import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import Table, { rows } from '../src/table.js'

describe('Table', () => {
  it('lists the rows with a size', () => {
    assert.deepEqual([...rows()], ['a: 1', 'c: 2'])
  })

  it('begins with its title', () => {
    assert.match(new Table('Sizes').text, /^Sizes\n/u)
  })
})
