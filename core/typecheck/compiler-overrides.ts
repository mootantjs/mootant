/**
 * Compiler options the type check overrides. It turns off the checks of names
 * and labels a mutant leaves unused, of cases it lets fall through and of
 * returns it leaves implicit: they find untidy code, not wrong types, as tidied
 * the code does what the mutant does and passes, so the tests still have to
 * catch it. It turns on the check of unreachable code, which is untidy too,
 * only to tell the errors in such code apart (`listTypeErrors`). Stryker's
 * checker turns off the checks of unused parameters, unreachable code and
 * fallthrough.
 */
export const COMPILER_OVERRIDES = {
  noFallthroughCasesInSwitch: false,
  allowUnreachableCode: false,
  noUnusedParameters: false,
  noImplicitReturns: false,
  allowUnusedLabels: true,
  noUnusedLocals: false,
}
