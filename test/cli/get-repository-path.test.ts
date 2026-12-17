import { realpath, symlink, mkdtemp, mkdir, rm } from 'node:fs/promises'
import { describe, expect, it } from 'vitest'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { createGitRepository } from '../helpers/create-git-repository'
import { getRepositoryPath } from '../../cli/get-repository-path'

describe('getRepositoryPath', () => {
  it('gives the path of the project root in its repository, empty at the top, through a link too', async () => {
    let repository = await createGitRepository()
    let outside = await mkdtemp(path.join(tmpdir(), 'mootant-link-'))
    try {
      await mkdir(path.join(repository.root, 'packages/app'), {
        recursive: true,
      })
      await symlink(
        path.join(repository.root, 'packages/app'),
        path.join(outside, 'app'),
      )

      await expect(getRepositoryPath(repository.root)).resolves.toBe('')
      await expect(
        getRepositoryPath(path.join(repository.root, 'packages/app')),
      ).resolves.toBe('packages/app')
      await expect(getRepositoryPath(path.join(outside, 'app'))).resolves.toBe(
        'packages/app',
      )
    } finally {
      await rm(outside, { recursive: true, force: true })
      await repository.remove()
    }
  })

  it('gives the absolute real path of a project outside a repository, or the path as given when it is missing', async () => {
    let outside = await mkdtemp(path.join(tmpdir(), 'mootant-outside-'))
    try {
      await expect(getRepositoryPath(outside)).resolves.toBe(
        await realpath(outside),
      )
      await expect(
        getRepositoryPath(path.join(outside, 'missing')),
      ).resolves.toBe(path.join(outside, 'missing'))
    } finally {
      await rm(outside, { recursive: true, force: true })
    }
  })
})
