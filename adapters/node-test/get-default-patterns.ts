import type { NodeTestCommand } from './types/node-test-command'

/**
 * Gives the globs of the test files a tool runs when the command names none:
 * those of Node for `node`, with TypeScript extensions when types are stripped;
 * the one that tsx gives Node instead of them; `*.test` and `*.spec` files with
 * `.js` and `.ts` for better-node-test; `*.test` files for borp, with
 * TypeScript extensions where it finds them. Node spells its own with braces,
 * which make 24 globs of one. Here the extensions are an extended glob, so that
 * fewer globs find the same files about twice as fast, but not after the bare
 * name `test`, as only names without magic keep their letter case on macOS and
 * Windows.
 *
 * @param tool - Tool of the test command.
 * @param typescript - Whether they include TypeScript files, which those of tsx
 *   and better-node-test always do.
 * @returns Globs relative to the project root.
 */
export function getDefaultPatterns(
  tool: NodeTestCommand['tool'],
  typescript: boolean,
): string[] {
  let extensions = [
    'cjs',
    'mjs',
    'js',
    ...(typescript ? ['cts', 'mts', 'ts'] : []),
  ]
  switch (tool) {
    case 'borp': {
      return [`**/*.test.{${extensions.join(',')}}`]
    }
    case 'node': {
      return [
        `**/test.{${extensions.join(',')}}`,
        `**/{test/**/*,test-*,*[-._]test}.@(${extensions.join('|')})`,
      ]
    }
    case 'bnt': {
      return ['**/*.{test,spec}.{js,ts}']
    }
    case 'tsx': {
      return ['**/{test,test/**/*,test-*,*[-._]test}.?(c|m)@(t|j)s']
    }
  }
}
