import type { BunTestContext, BunTask } from 'bun:test'

/**
 * Makes the context that Bun gives a hook for the test it runs for. Bun keeps
 * its own values on the prototype, so a fixture of the same name, which a test
 * can assign to the result, hides one.
 *
 * @param task - What Bun tells of the test.
 * @param skip - Ends the test as a skipped one.
 * @returns The context of a test without fixtures.
 */
export function createBunContext(
  task: BunTask,
  skip: BunTestContext['skip'] = () => {},
): BunTestContext {
  return Object.create({ skip, task }) as BunTestContext
}
