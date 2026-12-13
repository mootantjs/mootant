import { readFileSync } from 'node:fs'

export default {
  plugins: [
    {
      transform(code, id) {
        if (id.endsWith('/src/sum.ts') && code !== readFileSync(id, 'utf8')) {
          throw new Error('The text with mutants of src/sum.ts is rejected.')
        }
        return null
      },
      name: 'reject-mutants',
      enforce: 'pre',
    },
  ],
  test: {
    include: ['test/computed.test.ts'],
  },
}
