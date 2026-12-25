import bun from 'bun'

import { installChildRecorder } from './install-child-recorder'

/**
 * Preload of the processes and workers that the tests start in the dry run of
 * all files with switched files; Bun runs those that a bunfig.toml names before
 * it, and in a process that reads the file late, as `bun run <file>` does, in
 * its place. A process that a test gave variables of its own may lack
 * mootant's.
 */
let unit = process.env['MOOTANT_CHILD']
if (unit !== undefined) {
  installChildRecorder(bun, unit)
}
