/* Cspell:words aesm */

import { describe, expect, it } from 'vitest'

import { indexEnvironmentHashes } from '../../../adapters/shared/index-environment-hashes'
import { PACKAGE_MANAGER_PATH } from '../../../adapters/shared/package-manager-path'
import { hashVariables } from '../../../adapters/shared/hash-variables'
import { createDigest } from '../../../core/cache/create-digest'

describe('indexEnvironmentHashes', () => {
  it('sorts the hashes by name and hashes all but volatile and ignored ones', () => {
    let hashes = indexEnvironmentHashes(
      [
        ['PWD', 'w'],
        ['B', 'b'],
        ['VITEST_POOL_ID', 'v'],
        ['A', 'a'],
      ],
      ['VITEST_POOL_ID'],
    )

    expect(hashes).toStrictEqual({
      '*': createDigest([
        ['A', 'a'],
        ['B', 'b'],
      ]),
      'names=': createDigest(['A', 'B']),
      VITEST_POOL_ID: 'v',
      PWD: 'w',
      A: 'a',
      B: 'b',
    })
    expect(Object.keys(hashes)).toStrictEqual([
      'A',
      'B',
      'PWD',
      'VITEST_POOL_ID',
      'names=',
      '*',
    ])
  })

  it('leaves the variables CI changes on every run out of the hash of all of them', () => {
    let hashes = indexEnvironmentHashes(
      [
        ['GITHUB_RUN_NUMBER', 'n'],
        ['GITHUB_RUN_ID', 'r'],
        ['GITHUB_SHA', 's'],
        ['A', 'a'],
      ],
      [],
    )

    expect(hashes).toStrictEqual({
      '*': createDigest([['A', 'a']]),
      'names=': createDigest(['A']),
      GITHUB_RUN_NUMBER: 'n',
      GITHUB_RUN_ID: 'r',
      GITHUB_SHA: 's',
      A: 'a',
    })
  })

  it('leaves the cloud of the machine out only where GitHub hosts it', () => {
    let machine = [
      ['HCA_CLOUD_PROVIDER', 'p'],
      ['SGX_AESM_ADDR', 's'],
    ] as const
    let [hosted] = Object.entries(
      hashVariables({ RUNNER_ENVIRONMENT: 'github-hosted' }),
    ) as [[string, string]]
    let own = ['RUNNER_ENVIRONMENT', 'self-hosted'] as const

    expect(indexEnvironmentHashes([...machine, hosted], [])).toMatchObject({
      'names=': createDigest(['RUNNER_ENVIRONMENT']),
      '*': createDigest([hosted]),
      HCA_CLOUD_PROVIDER: 'p',
      SGX_AESM_ADDR: 's',
    })
    expect(indexEnvironmentHashes([...machine, own], [])).toMatchObject({
      'names=': createDigest([
        'HCA_CLOUD_PROVIDER',
        'RUNNER_ENVIRONMENT',
        'SGX_AESM_ADDR',
      ]),
      '*': createDigest([machine[0], own, machine[1]]),
    })
    expect(indexEnvironmentHashes(machine, [])).toMatchObject({
      '*': createDigest(machine),
    })
  })

  it('takes the path of a package manager without the folder of a CI job for the hash of all, and keeps the whole one by name', () => {
    let hashes = indexEnvironmentHashes(
      [
        ['npm_execpath=', 'listed'],
        ['npm_execpath', 'exact'],
        ['A', 'a'],
      ],
      [],
    )

    expect(hashes).toStrictEqual({
      '*': createDigest([
        ['A', 'a'],
        ['npm_execpath', 'listed'],
      ]),
      'names=': createDigest(['A', 'npm_execpath']),
      [PACKAGE_MANAGER_PATH.exact]: 'exact',
      A: 'a',
    })
  })

  it('hashes no variables at all', () => {
    expect(indexEnvironmentHashes([], [])).toStrictEqual({
      'names=': createDigest([]),
      '*': createDigest([]),
    })
  })
})
