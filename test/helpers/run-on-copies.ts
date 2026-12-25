import { writeFile, readFile, mkdtemp, cp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import type { Mutant } from '../../types/mutant/mutant'

import { applyMutant } from './apply-mutant'

/**
 * Applies the mutants of a project by hand, one at a time, to copies of the
 * project, two copies at a time.
 *
 * @param root - Root of the project.
 * @param mutants - Mutants to apply.
 * @param run - Runs the tests of a copy; it gets the root of the copy and the
 *   mutant in it, or null for the copy without one, which runs first.
 * @returns What the runs gave: without a mutant, and by mutant id.
 */
export async function runOnCopies(
  root: string,
  mutants: Mutant[],
  run: (copy: string, mutant: Mutant | null) => Promise<string>,
): Promise<{ verdicts: Map<string, string>; original: string }> {
  let copies = await Promise.all(
    [0, 1].map(async () => {
      let copy = await mkdtemp(path.join(tmpdir(), 'mootant-reference-'))
      await cp(root, copy, { recursive: true })
      return copy
    }),
  )
  try {
    let original = await run(copies[0]!, null)
    let verdicts = new Map<string, string>()
    let queue = [...mutants]

    /**
     * Runs the next mutants of the queue in one copy, one after another.
     *
     * @param copy - Root of the copy.
     */
    async function drain(copy: string): Promise<void> {
      let mutant = queue.shift()
      if (!mutant) {
        return
      }
      let file = path.join(copy, mutant.file)
      let text = await readFile(file, 'utf8')
      await writeFile(file, applyMutant(text, mutant))
      verdicts.set(mutant.id, await run(copy, mutant))
      await writeFile(file, text)
      await drain(copy)
    }

    await Promise.all(copies.map(drain))
    return { verdicts, original }
  } finally {
    await Promise.all(
      copies.map(copy => rm(copy, { recursive: true, force: true })),
    )
  }
}
