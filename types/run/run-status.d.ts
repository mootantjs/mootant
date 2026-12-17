/**
 * Final state of a mutant after a run:
 *
 * - `Killed`: a test failed with the mutant active (`cause` tells how);
 * - `Timeout`: a test did not finish (hit limit, timer or hang, each confirmed by
 *   a second run); counts as detected;
 * - `Survived`: every test of the test files that cover it passed in a fresh
 *   module graph, and one of them reached it (always the isolated path);
 * - `NoCoverage`: no test reached it;
 * - `CompileError`: it survived, but its file in a TypeScript project does not
 *   type-check with it, as the tests ran it and as reports show it (`message`
 *   holds the first error); not scored;
 * - `Ignored`: an ignore directive excluded it; not run;
 * - `Error`: mootant could not reach a verdict (see diagnostics).
 */
export type RunStatus =
  | 'CompileError'
  | 'NoCoverage'
  | 'Survived'
  | 'Ignored'
  | 'Timeout'
  | 'Killed'
  | 'Error'
