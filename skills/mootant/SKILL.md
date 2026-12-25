---
name: mootant
description:
  'Closes the test gaps that Mootant mutation testing finds in JavaScript and
  TypeScript code. Use when the user asks to kill or fix surviving mutants,
  raise a mutation score, check whether the tests would catch a bug in their
  changes, or points to a Mootant report or a mutant id.'
license: MIT
---

# Mootant

A surviving mutant is a small change to the code that the tests did not detect.
For each one, find an input on which the original and the mutant behave
differently, and assert the right behavior in a test.

Mootant decides whether a test kills a mutant. You decide what the test should
say.

## Rules

1. A mutant is killed only when the last run reports it `Killed` or `Timeout`.
2. Change test files only, apart from ignore comments the user approved. Never
   edit the code under test, Mootant or runner config, thresholds or scripts,
   and never disable, delete or loosen a test that was there before you started.
3. Never compute an expected value with the code under test or a copy of its
   algorithm. Literals, independent fixtures, the identity of an input
   (`toBe(input)`), properties and invariants are fine. Note the source of each
   expected value: a requirement, docs, a comment, a test name, a caller, or
   only the code.
4. Assert what a caller can see: a return value, a thrown error, state the
   caller reads, or a call into another module, storage, the network or a
   callback passed in.
5. Keep the task in `.mootant/ledger.md`: the root, the commands, the scope, one
   row per mutant id (verdict, reason, test, confirming run) and the next step.
   After a context reset, read it first. Continue an unfinished task from it;
   start a new ledger only for a new task.
6. Once the first run has started, do not stop to ask. Put what needs the user's
   consent, such as installing, ignore comments and suspected bugs, in the
   report.
7. Never run two Mootant commands at once in one project.

## Start

| The user gives                                  | First step                                                                                                           |
| ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| A report to explain                             | Read it and the code it points to; run nothing.                                                                      |
| Mutant ids to fix                               | Run with `--mutant <id>` for each id and `--all`; they are the whole scope.                                          |
| A file or a function                            | Run on that file only.                                                                                               |
| A request about their changes or a pull request | Run with `--since <base>`: the base they named, else what `git rev-parse --abbrev-ref origin/HEAD` prints, else ask. |
| A request about changed tests only              | Run on the source files those tests import, without `--since`.                                                       |
| A request about the whole project, or no scope  | Run on the paths they named, else on `run.paths`, else ask.                                                          |

A report from earlier may be stale: recheck the ids you work on before you trust
it. Ids may be short prefixes: after the first run, use the full ids from its
report everywhere. The last run has the same scope as the first.

## Quick reference

`<mootant>` is the project's own Mootant: `npx --no mootant`,
`pnpm exec mootant` with pnpm, `yarn mootant` with Yarn 2 or later, or the
command the user gave. A bare `npx mootant` may download an unrelated package.

`node -p "require('mootant/package.json').version"` prints its version; with
Yarn 2 or later, run it as `yarn node -p …`. From 0.5.0 on, `<format>` is
`--format agent` and `<ext>` is `txt`: read the report as it is. Before 0.5.0,
or when no version prints, `<format>` is `--json` and `<ext>` is `json`: read
the report with the `node -e` lines below. Compare the numbers one by one:
0.10.0 comes after 0.5.0. The last run prints JSON on every version.

The project root is the folder of the Mootant config, searched from the current
folder up (a `mootant` key in package.json, `.mootantrc`, `mootant.config.*`),
else the current folder. Files in reports and `run.paths` are relative to the
root; paths on the command line and in recheck commands, to the current folder.
Run every command from one folder, keep the first run's `--config` and
`--preset`, and give no paths to use `run.paths`. The commands assume a POSIX
shell. In PowerShell, wrap each command that redirects output (`>` or `2>`) in
`cmd /c "..."` and read the reports as UTF-8: Windows PowerShell 5.1 writes
UTF-16, and other versions may re-encode characters such as `→`.

```sh
# A folder for the output, hidden from git
node -e "const fs=require('fs');fs.mkdirSync('.mootant',{recursive:true});fs.existsSync('.mootant/.gitignore')||fs.writeFileSync('.mootant/.gitignore','*')"

# The first run
<mootant> run [<paths>] [--since <base>] --no-fast --no-incremental --no-parallel-units [--mutant <id> --all] <format> > .mootant/before.<ext> 2> .mootant/before.log

# With --json: problems of the run, then one line per mutant
node -e "const r=require('./.mootant/before.json');console.log(JSON.stringify({schemaVersion:r.schemaVersion,diagnostics:r.diagnostics,summary:r.summary}))"
node -e "for(const m of require('./.mootant/before.json').mutants)console.log(m.id,m.status,m.file+':'+(m.focus||m).line,m.scope||'-',m.mutator,m.tests)"

# A recheck: the report's recheck with <mootant> in place of mootant and a --mutant for each id, always with --no-fast --no-incremental --no-parallel-units
<mootant> run [<paths>] --no-fast --no-incremental --no-parallel-units --mutant <id> [--mutant <id>] <format> --all > .mootant/recheck.<ext> 2> .mootant/recheck.log

# The last run: the first run's command with --json --all in place of <format>, then its check with every id of the ledger: the problems, the status of each id and, as new, any other Survived, NoCoverage or Error id
<mootant> run [<paths>] [--since <base>] --no-fast --no-incremental --no-parallel-units [--mutant <id>] --json --all > .mootant/after.json 2> .mootant/after.log
node -e "const r=require('./.mootant/after.json'),ids=process.argv.slice(1);console.log(JSON.stringify({schemaVersion:r.schemaVersion,diagnostics:r.diagnostics,summary:r.summary}));for(const id of ids)console.log(id,(r.mutants.find(m=>m.id===id)||{status:'missing'}).status);for(const m of r.mutants)if(!ids.includes(m.id)&&['Survived','NoCoverage','Error'].includes(m.status))console.log('new',m.id,m.status)" <id> <id>
```

An agent report starts with a line of settings and counts that ends with
`passed`, then, when it lists mutants, a `recheck:` line and a `legend:` line
that names the parts of a row, then the problems. Each file follows after an
empty line: its path, then rows two spaces in with their details four spaces in.
Above the rows, `@` names the function or constant around them, and
`<line>|<source>` their source line:

```text
src/price.ts
@ applyDiscount
25|  if (percent <= 0) {
  8yjn206d0brh 25:7 comparison-operator Survived tests=1  percent <= 0 → percent < 0
    extend: test/price.test.ts
    near: test/price.test.ts:30 "applyDiscount > applies a percent"
  qra1k6m55pdq 25:7 comparison-operator Survived tests=1  percent <= 0 → percent == 0
  m37n1smr0ja9 25:7 comparison-operator Survived tests=1  percent <= 0 → percent <= 1
```

A mutant in the report:

| Meaning                                     | Agent report                                                                                                                 | JSON                                                       |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| Mutant id                                   | The first word of a row                                                                                                      | `id`                                                       |
| Source file                                 | The path above the rows                                                                                                      | `file`                                                     |
| Where the change starts                     | `<line>:<column>` after the id                                                                                               | `focus` when it has one, else `line` and `column`          |
| Mutator and run verdict                     | The next two words                                                                                                           | `mutator`, `status`                                        |
| Source line                                 | `<line>\|<source>` above the row                                                                                             | `before`                                                   |
| The change                                  | `original → replacement` at the end of the row, with `⏎` for a line break, `␣` for a space at either end and `∅` for no text | `before` and `after`: the source lines without and with it |
| The function or constant containing it      | `@ <name>` above the row, `@ top level` for none                                                                             | `scope`                                                    |
| Number of covering tests                    | `tests=N`                                                                                                                    | `tests`                                                    |
| The first covering test                     | `near:` file, line and name                                                                                                  | `test`                                                     |
| Test files to extend, best first            | `extend:`                                                                                                                    | `testFiles`, each with its number of covering tests        |
| The message of an `Error` or `CompileError` | The `!` line under the row                                                                                                   | `message`                                                  |
| Why an ignore comment covers it             | After `·` at the end of the row                                                                                              | `reason`                                                   |
| Command to run it again                     | The `recheck:` line, with the id in place of `<id>`                                                                          | `recheck`                                                  |

`extend:` holds for the `Survived` and `NoCoverage` rows below it in the file,
and `near:` for the `Survived` rows, until another one replaces it; `none` means
those rows have none. `…` marks a cut in both reports. On a survivor, 0 covering
tests means only module loading, a setup file or a hook such as `beforeAll`
reached it. With `--all`, a killed or timed-out mutant is one row without a
source line, such as `<id> <line>:<column> <mutator> Killed in <test file>`; in
JSON it keeps only `id`, `file`, `line`, `column`, `mutator`, `status` and
`killedIn`, its `line` and `column` where the whole mutant starts, which can be
before the change.

| Recheck status      | Meaning                                                                                                                                                             |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Killed`, `Timeout` | Done.                                                                                                                                                               |
| `Survived`          | The tests did not detect it: the input misses the change, no assertion checks what changed, a mock hides it, or nothing differs.                                    |
| `NoCoverage`        | No test reached the code: check the test's import and the runner's test pattern.                                                                                    |
| `Error`             | Mootant could not test it: report its message; do not retry.                                                                                                        |
| `Ignored`           | An ignore comment covers it.                                                                                                                                        |
| `CompileError`      | The tests did not detect it, but its file does not type-check with it, so no test needs to kill it; its message is the first type error. It stays out of the score. |

Read the problems of every run before its mutants. In an agent report, they are
on the first line, which names the threshold when there is one, counts `Error`
mutants and ends with `passed`, and in the `error:` and `warning:` lines before
the first file, each with its code in brackets at the end. In JSON, they are
`diagnostics`, `summary.totalErrors`, `summary.totalErrorMutants`,
`summary.threshold` and `summary.passed`. An error such as `read-error` or
`parse-error` means some code was not tested: report it. `passed false` with
exit code 1 comes from such errors, from `Error` mutants or from a score below
the threshold; tell them apart. An empty report needs the exit code or signal
and the whole log: an `Error:` line means Mootant stopped; otherwise the process
crashed, ran out of memory, was killed or is still running. Rerun only after it
has ended. If you rerun on a smaller path, list the rest as not reached.

## Loop

1. **Prepare.** Unless the user gave a command, check that package.json lists
   `mootant` and the version command of Quick reference prints a version; if
   not, stop and give the user the install command. That version picks
   `<format>`. Make the folder and start the ledger with the request, the root,
   the scope and the output of `git status --porcelain`. Before you edit a test
   file that already has changes, save its `git diff HEAD` in the ledger, or a
   copy in `.mootant/` when git does not track it.
2. **Run once**, as Start says, in the background or with the longest timeout,
   and wait for the exit. Read its problems. An `Error:` line in the log, not an
   `error:` line of the report: report it with the lines under it and stop; if
   it says `Unknown option '--format'`, take `--json` as `<format>` and `json`
   as `<ext>`, and run again instead. A JSON `schemaVersion` other than 3, 4, 5
   or 6: stop, this skill does not fit this Mootant. No mutants to act on and no
   errors: say so and stop.
3. **Ledger.** One row per full id; the report keeps the rest. A `Survived` or
   `NoCoverage` mutant starts as `pending`. Any other status already settles the
   mutant, so write no test for it: record `Killed` and `Timeout` as `killed`,
   `Error` as `not testable`, and `Ignored` and `CompileError` as they are. Over
   20 `pending` rows: tell the user the counts per file and work file by file in
   the report's order.
4. **Witness, then test.** In a file, take one function's `pending` mutants (its
   `@` line, or `scope`) with those in the constants it reads (0 covering
   tests); log and message text last. Write the witness: input, original
   behavior, mutant behavior, source. If the covering test already feeds that
   input, add an assertion to it and keep its inputs. Otherwise add the smallest
   behavior test to the first file to extend, in its style. Before the first
   test for a mutator, read its row in
   [references/mutators.md](references/mutators.md). Run the file with the
   project's runner. If your assertion fails and its value has a source other
   than the code, the code may be wrong: remove only the assertion or the test
   you added, keep the existing tests and the user's changes, and record a
   suspected bug with the input and both values. Otherwise fix your test until
   it passes.
5. **Recheck** a function's ids together and read the status of each. "Tests
   fail without mutants" on a test you did not write: stop and report. Still
   `Survived` or `NoCoverage` after two rechecks: `could not kill`, with what
   you tried.
6. **Close.** Run the project's tests for the changed files, and its typecheck
   and lint scripts when it has them. Do the last run and its check with every
   id of the ledger, and read the problems it prints first. Take each id's final
   status from the check. Compare `git status --porcelain` and the saved diffs
   and copies with the ones in the ledger: your changes are in test files only,
   and the user's are intact. Write the report.

## Verdicts

`killed` · `pinned` (killed; the expected value comes only from the code) ·
`suspected bug` (another source says the original is wrong; no test kept) ·
`equivalent` (with its reason, and an ignore comment when one hides only
equivalent mutants) · `could not kill` · `not testable` (`Error`, child process,
global setup) · `not reached`. A guessed verdict is worse than `not reached`.

## No coverage

No test reached the code, so it needs a test that calls the code and checks its
result. Read the problems first: `never-served` means no test loaded the file
through the test runner's transform, `unswitched-child` that tests load it in
child processes or workers, where no mutant runs. If tests import it through a
built copy, an external or a pre-bundled dependency, or only in such a process,
report that rather than writing a second set of tests. If no test imports it,
there is no file to extend: create a test file named and placed like the
project's others. Write one test per behavior of each uncovered function, not
one per mutant. Their expected values usually come only from the code: `pinned`.

## Equivalent mutants

Equivalent means no caller can observe the change for any input the code
accepts: same result, error, state and calls into other modules. Write why, for
the whole input domain: other types such as BigInt, `NaN`, `-0`, empty values,
other branches, thrown errors and effects. Inputs on which both versions agree
support the argument but never prove it, since `Survived` only means the tests
did not detect the change. Without the argument, the verdict is
`could not kill`. To try inputs on the mutant, put them with the original's
outputs in a throwaway test and recheck: `Killed` or `Timeout` means you found a
real test, so keep it; otherwise delete the throwaway test.

An ignore comment hides every mutant of the named mutators on the next line, not
one id; a mutant is on the line of its agent row, which is the line of its
`focus` in JSON when it has one, and its `line` otherwise. When the line before
it is inside a string or template that spans lines, no next-line comment reaches
the mutant: propose `// mootant-ignore-start <mutator>: <reason>` and
`// mootant-ignore-end` around the statement instead, with the same checks.
Before you propose `// mootant-ignore-next-line <mutator>: <reason>`, with
mutator names separated by commas and never without one, list what it would hide
with `<mootant> list <file> --json`. Propose it only when each of those mutants
is equivalent, and show the user each one with its reason. When the user
approves, add the comment and list the file again: the new `Ignored` mutants
must be exactly the ones you showed, with no new warning in `diagnostics`. A
coarse mutant that comes back gets its own row.

## Report

Include these parts in the report:

- Scope and command.
- The score of that scope before → after, with the counts of errors and `Error`
  mutants. `Error` mutants are excluded from the score.
- Killed mutants, confirmed by the last run.
- Needs your decision: pinned tests, suspected bugs, equivalent mutants and
  anything that needs installing. For a proposed ignore comment, list every
  mutant it would hide and why each is equivalent.
- Could not kill.
- Not testable.
- Not reached.
- Changed files.

Commit, push or open a pull request only when the user asks.

## Common mistakes

| You notice                                                                 | Do instead                                                                                   |
| -------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Putting the code's value into `expect` after your new test fails           | Check the value's source. Misread code: fix the test. A requirement backs it: suspected bug. |
| `toHaveBeenCalled*` on a helper of the same module, or on which branch ran | Assert the result. A call into another module, storage or a callback is itself the effect.   |
| "The rest are probably equivalent", or `pending` rows at the end           | One verdict per id. Out of time: `not reached`, and say so.                                  |
| "Equivalent" after failed attempts, or because a recheck said `Survived`   | That is `could not kill` until you can say why no input shows the change.                    |
| `statement-removal` added to an ignore comment to hide the coarse mutant   | Give that mutant its own row. List it only when removing the statement is invisible too.     |
| The score went up, so the tests improved                                   | Compare statuses by id: errors, `Error` and `CompileError` mutants leave the score.          |
| A run on the whole project for a request about one mutant or one file      | Keep to the scope from Start.                                                                |
| A snapshot or log text assertion added only for a mutant                   | Only when the text is a contract.                                                            |
| A new test reads the real clock, randomness, the network or timers         | Use the project's fakes. A kill from a flaky test is not a kill.                             |

## Done when

- Every id in the scope has one verdict in the ledger.
- Every `killed` and `pinned` id is `Killed` or `Timeout` in `after.json`; the
  report explains any id that is `missing` or has another status.
- The report names every error in the last run's `diagnostics`.
- The check prints no `new` id: a coarse mutant that an approved ignore comment
  brought back has its own row.
- Your changes are in test files only, plus approved ignore comments, and the
  user's changes are intact.
