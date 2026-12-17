import { realpath } from 'node:fs/promises'
import path from 'node:path'

import { getDisplayPath } from '../core/run/get-display-path'
import { findGitRoot } from '../core/git/find-git-root'

/**
 * Finds where the project root is in its git repository, since GitHub
 * annotations and SARIF results name files from the root of the repository: its
 * path there with `/` separators, empty at the top. When git cannot tell, such
 * as outside a repository or without git, the absolute real path of the project
 * root stands in, with `/` separators, which GitHub makes relative to the
 * workspace.
 *
 * @param root - Project root of the run.
 * @returns Such as `packages/app`, an empty string or an absolute path.
 */
export async function getRepositoryPath(root: string): Promise<string> {
  let real = root
  try {
    real = await realpath(root)
    return getDisplayPath(real, await findGitRoot(real))
  } catch {
    return real.replaceAll(path.sep, '/')
  }
}
