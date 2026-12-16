import { describe, expect, it } from 'vitest'

import { isProjectPath } from '../../../../cli/html/client/is-project-path'

describe('isProjectPath', () => {
  it.each(['src/cart.ts', 'src', 'x/../y', '..x', '.config/a.ts'])(
    'takes %s, a path inside the root',
    file => {
      expect(isProjectPath(file)).toBe(true)
    },
  )

  it.each(['../x', '..', '/abs', String.raw`C:\x`, 'c:/x'])(
    'refuses %s, a path that leaves the root or starts at another one',
    file => {
      expect(isProjectPath(file)).toBe(false)
    },
  )
})
