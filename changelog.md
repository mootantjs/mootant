# Changelog

## v0.8.0

[compare changes](https://github.com/mootantjs/mootant/compare/v0.7.0...v0.8.0)

### 🚀 Features

- Add argument removal mutator
  ([65e117a6](https://github.com/mootantjs/mootant/commit/65e117a6))
- Add argument swap mutator
  ([c1ca993f](https://github.com/mootantjs/mootant/commit/c1ca993f))
- Allow parallel units with fresh jest workers
  ([9ce9bdef](https://github.com/mootantjs/mootant/commit/9ce9bdef))
- Add mootant and plugin versions to reports
  ([8d1ef056](https://github.com/mootantjs/mootant/commit/8d1ef056))
- Add configuration hash to json reports
  ([76d9d810](https://github.com/mootantjs/mootant/commit/76d9d810))
- Mark runs limited by mutant ids in reports
  ([976a2169](https://github.com/mootantjs/mootant/commit/976a2169))
- ⚠️ Write all report files with one option
  ([4914e149](https://github.com/mootantjs/mootant/commit/4914e149))
- ⚠️ Support typescript 7.1 in the type check
  ([61a68e01](https://github.com/mootantjs/mootant/commit/61a68e01))

### 🏎 Performance Improvements

- ⚠️ List changed files without reading the rest
  ([83cdb799](https://github.com/mootantjs/mootant/commit/83cdb799))
- Speed up stable mutant ids
  ([af276c01](https://github.com/mootantjs/mootant/commit/af276c01))
- Speed up cached runs and mutant listing
  ([2140a00b](https://github.com/mootantjs/mootant/commit/2140a00b))

### 🐞 Bug Fixes

- ⚠️ Keep mutants behind stateful reads in strict
  ([cb9b9257](https://github.com/mootantjs/mootant/commit/cb9b9257))
- ⚠️ Keep await mutants in loops over iterators
  ([b1205aa4](https://github.com/mootantjs/mootant/commit/b1205aa4))
- ⚠️ Keep await mutants behind guessed types
  ([fd64fc69](https://github.com/mootantjs/mootant/commit/fd64fc69))
- ⚠️ Track paths whose presence a call reveals
  ([e871af59](https://github.com/mootantjs/mootant/commit/e871af59))
- Keep cache choice in recheck commands
  ([b86c7af0](https://github.com/mootantjs/mootant/commit/b86c7af0))
- Keep finished verdicts of interrupted runs
  ([c9a1e0d9](https://github.com/mootantjs/mootant/commit/c9a1e0d9))
- Reuse cached verdicts between ci runners
  ([79b916e1](https://github.com/mootantjs/mootant/commit/79b916e1))

#### ⚠️ Breaking Changes

- ⚠️ Write all report files with one option
  ([4914e149](https://github.com/mootantjs/mootant/commit/4914e149))
- ⚠️ Support typescript 7.1 in the type check
  ([61a68e01](https://github.com/mootantjs/mootant/commit/61a68e01))
- ⚠️ List changed files without reading the rest
  ([83cdb799](https://github.com/mootantjs/mootant/commit/83cdb799))
- ⚠️ Keep mutants behind stateful reads in strict
  ([cb9b9257](https://github.com/mootantjs/mootant/commit/cb9b9257))
- ⚠️ Keep await mutants in loops over iterators
  ([b1205aa4](https://github.com/mootantjs/mootant/commit/b1205aa4))
- ⚠️ Keep await mutants behind guessed types
  ([fd64fc69](https://github.com/mootantjs/mootant/commit/fd64fc69))
- ⚠️ Track paths whose presence a call reveals
  ([e871af59](https://github.com/mootantjs/mootant/commit/e871af59))

### ❤️ Contributors

- Azat S. ([@azat-io](https://github.com/azat-io))

## v0.7.0

[compare changes](https://github.com/mootantjs/mootant/compare/v0.6.0...v0.7.0)

### 🚀 Features

- Add bun adapter
  ([58d4ceb9](https://github.com/mootantjs/mootant/commit/58d4ceb9))
- Let plugins find imports of type names
  ([6c3de863](https://github.com/mootantjs/mootant/commit/6c3de863))
- Tell dates, maps and sets apart in type hints
  ([745f79fc](https://github.com/mootantjs/mootant/commit/745f79fc))
- Replace results with null or a date by type
  ([91e19a53](https://github.com/mootantjs/mootant/commit/91e19a53))
- Remove copies of dates, maps and sets
  ([9736c00a](https://github.com/mootantjs/mootant/commit/9736c00a))
- ⚠️ Remove math limits and rounding in mutants
  ([e287afe6](https://github.com/mootantjs/mootant/commit/e287afe6))

### 🏎 Performance Improvements

- Group report files without copying lists
  ([0ca6226b](https://github.com/mootantjs/mootant/commit/0ca6226b))
- Read changed lines from git in parallel
  ([62c5dc34](https://github.com/mootantjs/mootant/commit/62c5dc34))
- Exit as soon as the last test process closes
  ([6973e56e](https://github.com/mootantjs/mootant/commit/6973e56e))

### 🐞 Bug Fixes

- Mutate files that declare ambient constants
  ([1285cb36](https://github.com/mootantjs/mootant/commit/1285cb36))
- Tell ended tests from hung ones
  ([e3bbdd41](https://github.com/mootantjs/mootant/commit/e3bbdd41))
- Keep the killing test field in full reports
  ([9ed9af5e](https://github.com/mootantjs/mootant/commit/9ed9af5e))
- ⚠️ Reject ambiguous results of isolated runs
  ([2e750159](https://github.com/mootantjs/mootant/commit/2e750159))
- ⚠️ Pick node test files as node does
  ([b08bc2b0](https://github.com/mootantjs/mootant/commit/b08bc2b0))
- Keep file list scroll when switching files
  ([e104d876](https://github.com/mootantjs/mootant/commit/e104d876))
- ⚠️ Call methods on their object in mutants
  ([460bbf04](https://github.com/mootantjs/mootant/commit/460bbf04))
- ⚠️ Run vitest in a process of its own
  ([df54b03d](https://github.com/mootantjs/mootant/commit/df54b03d))
- Mark closing brackets of changed calls
  ([8cfec5ea](https://github.com/mootantjs/mootant/commit/8cfec5ea))

#### ⚠️ Breaking Changes

- ⚠️ Remove math limits and rounding in mutants
  ([e287afe6](https://github.com/mootantjs/mootant/commit/e287afe6))
- ⚠️ Reject ambiguous results of isolated runs
  ([2e750159](https://github.com/mootantjs/mootant/commit/2e750159))
- ⚠️ Pick node test files as node does
  ([b08bc2b0](https://github.com/mootantjs/mootant/commit/b08bc2b0))
- ⚠️ Call methods on their object in mutants
  ([460bbf04](https://github.com/mootantjs/mootant/commit/460bbf04))
- ⚠️ Run vitest in a process of its own
  ([df54b03d](https://github.com/mootantjs/mootant/commit/df54b03d))

### ❤️ Contributors

- Azat S. ([@azat-io](https://github.com/azat-io))

## v0.6.0

[compare changes](https://github.com/mootantjs/mootant/compare/v0.5.0...v0.6.0)

### 🚀 Features

- Infer types of destructured parameters
  ([e92a5e2b](https://github.com/mootantjs/mootant/commit/e92a5e2b))
- Add copy removal mutator
  ([883d127a](https://github.com/mootantjs/mootant/commit/883d127a))
- ⚠️ Mutate jsx elements and attributes
  ([f850bcff](https://github.com/mootantjs/mootant/commit/f850bcff))
- ⚠️ Require batch runs only from batch adapters
  ([b461c497](https://github.com/mootantjs/mootant/commit/b461c497))
- Let plugins check mutator options
  ([f92c6b9f](https://github.com/mootantjs/mootant/commit/f92c6b9f))

### 🏎 Performance Improvements

- Load only the chosen command
  ([e4abe9ce](https://github.com/mootantjs/mootant/commit/e4abe9ce))
- Speed up cached runs of large projects
  ([15b53b70](https://github.com/mootantjs/mootant/commit/15b53b70))

### 🐞 Bug Fixes

- Name the mutator whatever a plugin throws
  ([e0f760b3](https://github.com/mootantjs/mootant/commit/e0f760b3))
- Rerun tests when adapter options change
  ([50bb716f](https://github.com/mootantjs/mootant/commit/50bb716f))

#### ⚠️ Breaking Changes

- ⚠️ Mutate jsx elements and attributes
  ([f850bcff](https://github.com/mootantjs/mootant/commit/f850bcff))
- ⚠️ Require batch runs only from batch adapters
  ([b461c497](https://github.com/mootantjs/mootant/commit/b461c497))

### ❤️ Contributors

- Azat S. ([@azat-io](https://github.com/azat-io))

## v0.5.0

[compare changes](https://github.com/mootantjs/mootant/compare/v0.4.0...v0.5.0)

### 🚀 Features

- Let plugins resolve imports and test their mutators
  ([3b8e4ea](https://github.com/mootantjs/mootant/commit/3b8e4ea))
- Improve plugin api
  ([c21834b](https://github.com/mootantjs/mootant/commit/c21834b))
- Add browser ui to run command
  ([6c93292](https://github.com/mootantjs/mootant/commit/6c93292))
- ⚠️ Check the types of surviving mutants
  ([18bdaf9](https://github.com/mootantjs/mootant/commit/18bdaf9))
- Add compact report format for ai agents
  ([896bf0d](https://github.com/mootantjs/mootant/commit/896bf0d))
- Add github report format and sarif output
  ([04320b6](https://github.com/mootantjs/mootant/commit/04320b6))

### 🏎 Performance Improvements

- Shrink the npm package
  ([2de1082](https://github.com/mootantjs/mootant/commit/2de1082))

### 🐞 Bug Fixes

- Load peer packages from the project
  ([6f482cb](https://github.com/mootantjs/mootant/commit/6f482cb))
- Check options of built-in mutators
  ([a2aa21b](https://github.com/mootantjs/mootant/commit/a2aa21b))
- Run vitest tests with computed imports
  ([cd01085](https://github.com/mootantjs/mootant/commit/cd01085))
- Check replacement texts of plugin mutators
  ([f9f958b](https://github.com/mootantjs/mootant/commit/f9f958b))
- Stop hung tests on windows
  ([1fd0684](https://github.com/mootantjs/mootant/commit/1fd0684))
- Strip bom from json configs and manifests
  ([7045cd2](https://github.com/mootantjs/mootant/commit/7045cd2))
- Fall back to jiti with a cache in the project
  ([9f572c5](https://github.com/mootantjs/mootant/commit/9f572c5))

#### ⚠️ Breaking Changes

- ⚠️ Check the types of surviving mutants
  ([18bdaf9](https://github.com/mootantjs/mootant/commit/18bdaf9))

### ❤️ Contributors

- Azat S. ([@azat-io](https://github.com/azat-io))

## v0.4.0

[compare changes](https://github.com/mootantjs/mootant/compare/v0.3.0...v0.4.0)

### 🚀 Features

- Add favicon to html report
  ([3d54fa2](https://github.com/mootantjs/mootant/commit/3d54fa2))
- Add mocha adapter
  ([3bdd97b](https://github.com/mootantjs/mootant/commit/3bdd97b))

### 🏎 Performance Improvements

- Count printable ascii width without grapheme splitting
  ([0612a49](https://github.com/mootantjs/mootant/commit/0612a49))

### 🐞 Bug Fixes

- Run vitest projects with own vite servers
  ([e16a549](https://github.com/mootantjs/mootant/commit/e16a549))
- Move project output to stderr in json mode
  ([a7901fb](https://github.com/mootantjs/mootant/commit/a7901fb))
- Start node test runs when preloads print
  ([7f195ed](https://github.com/mootantjs/mootant/commit/7f195ed))
- Keep only the end of node probe output
  ([8bf58fe](https://github.com/mootantjs/mootant/commit/8bf58fe))
- State the real time limit of hung node tests
  ([d2d3d2d](https://github.com/mootantjs/mootant/commit/d2d3d2d))
- Keep cached verdicts across ci runs
  ([bb95a55](https://github.com/mootantjs/mootant/commit/bb95a55))
- Run node tests under yarn plug'n'play
  ([92a0bc3](https://github.com/mootantjs/mootant/commit/92a0bc3))
- Rerun units whose test file failed to load
  ([609426f](https://github.com/mootantjs/mootant/commit/609426f))
- Keep table columns readable on phones
  ([3a52103](https://github.com/mootantjs/mootant/commit/3a52103))
- Align html report with docs design
  ([2019aca](https://github.com/mootantjs/mootant/commit/2019aca))
- Polish report layout, focus styles and controls
  ([1994ff0](https://github.com/mootantjs/mootant/commit/1994ff0))

### ❤️ Contributors

- Azat S. ([@azat-io](https://github.com/azat-io))

## v0.3.0

[compare changes](https://github.com/mootantjs/mootant/compare/v0.2.0...v0.3.0)

### 🚀 Features

- Add option for parallel runs of a test file
  ([1fe508b](https://github.com/mootantjs/mootant/commit/1fe508b))

### 🏎 Performance Improvements

- Reuse the last dry run when nothing changed
  ([70c99d6](https://github.com/mootantjs/mootant/commit/70c99d6))
- Record test locations only in dry runs
  ([86313ff](https://github.com/mootantjs/mootant/commit/86313ff))
- Start test processes before their units
  ([abc0607](https://github.com/mootantjs/mootant/commit/abc0607))
- Cache compiled modules in test processes
  ([2e52f65](https://github.com/mootantjs/mootant/commit/2e52f65))

### 🐞 Bug Fixes

- Load typescript configs of commonjs packages
  ([46b789f](https://github.com/mootantjs/mootant/commit/46b789f))
- Keep cached verdicts after a reinstall
  ([2e928f4](https://github.com/mootantjs/mootant/commit/2e928f4))
- Track files of installed packages
  ([2701ab6](https://github.com/mootantjs/mootant/commit/2701ab6))
- Stop test processes and clean up on signals
  ([219f4ab](https://github.com/mootantjs/mootant/commit/219f4ab))
- Run a unit again when its process dies
  ([f17e4be](https://github.com/mootantjs/mootant/commit/f17e4be))
- Track provided and defined values tests read
  ([dbab6e1](https://github.com/mootantjs/mootant/commit/dbab6e1))
- Track referenced typescript configs
  ([11b6f0a](https://github.com/mootantjs/mootant/commit/11b6f0a))
- Stop hung workers without ps
  ([1264a06](https://github.com/mootantjs/mootant/commit/1264a06))
- Raise a signal windows supports on interrupts
  ([b2a17c0](https://github.com/mootantjs/mootant/commit/b2a17c0))
- Let plugins declare their own skip rules
  ([5dfc73e](https://github.com/mootantjs/mootant/commit/5dfc73e))
- Export the types of the plugin api
  ([06abaa5](https://github.com/mootantjs/mootant/commit/06abaa5))
- Exit when something keeps the process running
  ([08c7a7f](https://github.com/mootantjs/mootant/commit/08c7a7f))
- Run a unit again when its tests stop early
  ([7459a1b](https://github.com/mootantjs/mootant/commit/7459a1b))

### ❤️ Contributors

- Azat S. ([@azat-io](https://github.com/azat-io))

## v0.2.0

[compare changes](https://github.com/mootantjs/mootant/compare/v0.1.0...v0.2.0)

### 🚀 Features

- Add option to mutate quoted jsx attributes
  ([cc84180](https://github.com/mootantjs/mootant/commit/cc84180))

### 🐞 Bug Fixes

- Drop only the files that break the dry run
  ([23935cc](https://github.com/mootantjs/mootant/commit/23935cc))
- Ignore one-off failures of tests that ran
  ([8d2d9f5](https://github.com/mootantjs/mootant/commit/8d2d9f5))
- ⚠️ Narrow removals to the removed element
  ([b6142d3](https://github.com/mootantjs/mootant/commit/b6142d3))
- Keep html comment regexes loading in vite 8
  ([033ae94](https://github.com/mootantjs/mootant/commit/033ae94))
- Confirm hit limit timeouts
  ([d3a61a5](https://github.com/mootantjs/mootant/commit/d3a61a5))
- Give rechecks the tests of the full run
  ([312ff7b](https://github.com/mootantjs/mootant/commit/312ff7b))
- Confirm fast mode timeouts with file time
  ([26656f8](https://github.com/mootantjs/mootant/commit/26656f8))
- Count unhandled errors as vitest does
  ([74d9766](https://github.com/mootantjs/mootant/commit/74d9766))
- Keep removals of string array elements
  ([aaa4689](https://github.com/mootantjs/mootant/commit/aaa4689))
- Keep returned locals that other code reads
  ([dda0203](https://github.com/mootantjs/mootant/commit/dda0203))
- Keep mutants under tests with effects
  ([a684578](https://github.com/mootantjs/mootant/commit/a684578))
- Keep boolean locals that other code reads
  ([4eb7fcb](https://github.com/mootantjs/mootant/commit/4eb7fcb))
- Run the mutants skipped changes are left to
  ([2824b83](https://github.com/mootantjs/mootant/commit/2824b83))
- Keep drops of falsy number defaults
  ([f018b9a](https://github.com/mootantjs/mootant/commit/f018b9a))
- Keep exit tests of loops with other exits
  ([f660892](https://github.com/mootantjs/mootant/commit/f660892))
- Track files plugins watch for virtual modules
  ([01b9137](https://github.com/mootantjs/mootant/commit/01b9137))
- Track files tests read outside the root
  ([996431f](https://github.com/mootantjs/mootant/commit/996431f))
- Warn when file times turn the cache off
  ([bd7af11](https://github.com/mootantjs/mootant/commit/bd7af11))

#### ⚠️ Breaking Changes

- ⚠️ Narrow removals to the removed element
  ([b6142d3](https://github.com/mootantjs/mootant/commit/b6142d3))

### ❤️ Contributors

- Azat S. ([@azat-io](https://github.com/azat-io))

## v0.1.0

### 🚀 Initial Release
