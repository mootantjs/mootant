import { afterAll, afterEach, beforeAll, describe, expect, it } from 'bun:test'

import { close, open, put } from '../src/session.ts'

describe('session', () => {
  let session = { isOpen: false, items: [] as string[] }

  beforeAll(() => {
    session = open('memory://')
  })

  afterEach(() => {
    session.items.length = 0
  })

  afterAll(() => {
    close(session)
  })

  it('counts what is put in', () => {
    expect(put(session, 'a')).toBe(1)
  })

  it('refuses other addresses', () => {
    expect(() => open('file://')).toThrow()
  })
})
