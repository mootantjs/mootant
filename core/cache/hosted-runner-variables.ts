/* Cspell:words aesm */

/**
 * Variables that tell in which cloud a machine that GitHub hosts runs, which a
 * job gets by chance; on any other machine they count as all others do.
 */
export const HOSTED_RUNNER_VARIABLES: ReadonlySet<string> = new Set([
  'HCA_CLOUD_PROVIDER',
  'SGX_AESM_ADDR',
])
