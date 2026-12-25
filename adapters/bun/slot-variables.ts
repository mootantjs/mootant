/**
 * Variables with the number of the process that Bun sets under `--parallel`,
 * from which projects make names of databases and ports.
 */
export const SLOT_VARIABLES = [
  'BUN_TEST_WORKER_ID',
  'VITEST_WORKER_ID',
  'VITEST_POOL_ID',
  'JEST_WORKER_ID',
]
