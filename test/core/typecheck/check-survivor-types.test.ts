import { realpath, symlink, mkdtemp, mkdir, rm } from 'node:fs/promises'
import { beforeAll, afterAll, describe, expect, it, vi } from 'vitest'
import { tmpdir } from 'node:os'
import path from 'node:path'

import type { TypeChecker } from '../../../core/typecheck/create-type-checker'
import type { FileMutants } from '../../../types/mutant/file-mutants'
import type { MutantResult } from '../../../types/run/mutant-result'
import type { RunResult } from '../../../types/run/run-result'
import type { RunEvent } from '../../../types/run/run-event'
import type { Mutant } from '../../../types/mutant/mutant'

import { checkSurvivorTypes } from '../../../core/typecheck/check-survivor-types'
import { loadTypescript } from '../../../core/typecheck/load-typescript'
import { locateTypescript } from '../../helpers/locate-typescript'
import { createRunResult } from '../../helpers/create-run-result'
import { writePackage } from '../../helpers/write-package'
import { createMutant } from '../../helpers/create-mutant'

vi.mock(
  import('../../../core/typecheck/load-typescript'),
  async importOriginal => {
    let actual = await importOriginal()
    return { loadTypescript: vi.fn(actual.loadTypescript) }
  },
)

/**
 * Texts of the files of the test project by path.
 */
const FILES: Record<string, string> = {
  'src/greet.ts': [
    'export function greet(user: { name: string } | undefined): string {',
    "  return user ? user.name : 'Hi'",
    '}',
    '',
    'export function hello(user: { name: string } | undefined): string {',
    '  if (user) {',
    '    return user.name',
    '  }',
    "  return 'Hi'",
    '}',
    '',
    'export function welcome(user: { name: string } | undefined): string {',
    "  if (!user) return 'Hi'",
    '  return user.name',
    '}',
    '',
  ].join('\n'),
  'src/form.tsx': [
    'function Field(props: { name: string; required?: boolean }): string {',
    '  return props.name',
    '}',
    '',
    'function Form(props: { title: string }): string {',
    '  return props.title',
    '}',
    '',
    'export function render(): string {',
    '  return (',
    '    <Form title="Sign in">',
    '      Email: <Field name="email" required />',
    '    </Form>',
    '  )',
    '}',
    '',
  ].join('\n'),
  'src/flags.ts': [
    'export function enabled(): true {',
    '  return true',
    '}',
    '',
    'export function named(user: { name: string } | undefined): string {',
    '  const known = user !== undefined',
    "  return known ? user.name : 'Hi'",
    '}',
    '',
  ].join('\n'),
  'src/inside.ts': [
    'function both(left: boolean, right: boolean): boolean {',
    '  return left && right',
    '}',
    '',
    'export function inside(a: number, b: number, c: number, d: number): boolean {',
    '  return both(a < b, c > d)',
    '}',
    '',
  ].join('\n'),
  'src/button.tsx': [
    "function Button(props: { size: 'large' | 'small' }): string {",
    '  return props.size',
    '}',
    '',
    'export function render(): string {',
    '  return <Button size="large" />',
    '}',
    '',
  ].join('\n'),
  'tsconfig.json': JSON.stringify({
    compilerOptions: {
      module: 'preserve',
      target: 'es2022',
      jsx: 'preserve',
      lib: ['es2022'],
      noEmit: true,
      strict: true,
      types: [],
    },
    include: ['src'],
  }),
  'src/coupon.ts': [
    'export interface Coupon {',
    '  code: string',
    '}',
    '',
    'export function describeCoupon(coupon: Coupon | undefined): string {',
    "  return coupon?.code ?? 'none'",
    '}',
    '',
  ].join('\n'),
  'src/cache.ts': [
    'export function read(cache: Map<string, number> | undefined): number {',
    '  if (!cache) {',
    '    cache = new Map()',
    '  }',
    '  return cache.size',
    '}',
    '',
  ].join('\n'),
  'src/pick.ts': [
    'export function pick(',
    '  a: string | undefined,',
    '  b: string,',
    '  c: number,',
    "): number | '' | undefined {",
    '  return a && b && c',
    '}',
    '',
  ].join('\n'),
  'src/one.ts': [
    'export function one(): number {',
    '  return 1',
    '}',
    '',
    'export let pair: [number, number] = [1, 2]',
    '',
  ].join('\n'),
  'src/dead.ts': [
    'export function dead(): number {',
    '  if (false) {',
    "    return 'x'",
    '  }',
    '  return 1',
    '}',
    '',
  ].join('\n'),
  'src/jsx.d.ts':
    'declare namespace JSX {\n  type Element = string\n  interface IntrinsicElements {}\n}\n',
  'src/total.ts':
    "import { price } from './price'\n\nexport let total: number = price * 2\n",
  'src/broken.ts': "export let count: number = 'one'\n\nexport let limit = 2\n",
  'scripts/build.ts': 'export let level: number = 1\n',
  'src/price.ts': 'export let price = 1\n',
  'src/plain.js': 'export let level = 1\n',
}

/**
 * Temporary directory of the test projects.
 */
let directory = ''

/**
 * Real path of the project with `typescript` and `tsconfig.json`.
 */
let project = ''

/**
 * Builds the result of a run of the test project whose mutants survived, unless
 * their status is given.
 *
 * @param root - Project root.
 * @param mutants - Mutants of the run, with the status of each.
 * @returns Result of the run.
 */
function createResult(
  root: string,
  mutants: [Mutant, MutantResult['status']?][],
): RunResult {
  let base = createRunResult()
  let files = new Map<string, FileMutants>()
  for (let [mutant] of mutants) {
    let file = files.get(mutant.file) ?? {
      absolute: path.join(root, mutant.file),
      source: FILES[mutant.file]!,
      file: mutant.file,
      diagnostics: [],
      parsed: true,
      skipped: [],
      mutants: [],
    }
    file.mutants.push(mutant)
    files.set(mutant.file, file)
  }
  return {
    ...base,
    results: mutants.map(([mutant, status = 'Survived']) => ({
      ...base.results[2]!,
      mutant,
      status,
    })),
    files: [...files.values()],
    root,
  }
}

/**
 * Replaces methods of the checker the next type check creates.
 *
 * @param getMethods - Gives the new methods from the checker.
 */
function replaceMethods(
  getMethods: (checker: TypeChecker) => Partial<TypeChecker>,
): void {
  let actual = vi.mocked(loadTypescript).getMockImplementation()!
  vi.mocked(loadTypescript).mockImplementationOnce(async root => {
    let loaded = await actual(root)
    return 'problem' in loaded ? loaded : (
        {
          createChecker: config => {
            let checker = loaded.createChecker(config)
            return { ...checker, ...getMethods(checker) }
          },
        }
      )
  })
}

/**
 * Checks the survivors of a result, with the events it reports.
 *
 * @param result - Result of the run.
 * @param signal - Signal of the run; one that never aborts when omitted.
 * @returns The checked result and the events.
 */
async function check(
  result: RunResult,
  signal?: AbortSignal,
): Promise<{ checked: RunResult; events: RunEvent[] }> {
  let events: RunEvent[] = []
  let controller = new AbortController()
  let checked = await checkSurvivorTypes(result, {
    report: event => {
      events.push(event)
    },
    signal: signal ?? controller.signal,
    root: result.root,
  })
  return { checked, events }
}

/**
 * Counts the checks and the releases of the checker the next type check
 * creates.
 *
 * @returns Spies of `check` and `dispose`.
 */
function spyOnChecker(): {
  dispose: ReturnType<typeof vi.fn>
  texts: ReturnType<typeof vi.fn>
} {
  let dispose = vi.fn()
  let texts = vi.fn()
  replaceMethods(checker => ({
    check: (name, text) => {
      texts(text)
      return checker.check(name, text)
    },
    dispose: () => {
      dispose()
      checker.dispose()
    },
  }))
  return { dispose, texts }
}

/**
 * Builds a mutant of a file of the test project that replaces the first
 * occurrence of a fragment.
 *
 * @param file - Path of the file in the project.
 * @param fragment - Text it replaces.
 * @param fields - Its id and replacement, and the fields that differ from an
 *   expression mutant.
 * @returns The mutant.
 */
function replace(
  file: string,
  fragment: string,
  fields: Pick<Mutant, 'replacement' | 'id'> & Partial<Mutant>,
): Mutant {
  let start = FILES[file]!.indexOf(fragment)
  return createMutant({ end: start + fragment.length, start, file, ...fields })
}

/**
 * Reads the status and message of every mutant of a result by id.
 *
 * @param result - Result of the run.
 * @returns Status and message by id.
 */
function readVerdicts(result: RunResult): Record<string, string> {
  return Object.fromEntries(
    result.results.map(verdict => [
      verdict.mutant.id,
      [verdict.status, verdict.message].filter(Boolean).join(' '),
    ]),
  )
}

/**
 * Creates a call that fails as one to a compiler that Ctrl+C ended: as the call
 * blocks this process, the run gets the signal only after it failed.
 *
 * @param interrupt - Aborts the run.
 * @returns Call that throws, with the run aborted in the next turn.
 */
function createInterruptedCall(interrupt: () => void): () => never {
  return () => {
    setImmediate(interrupt)
    throw new Error('Unexpected EOF.')
  }
}

describe('checkSurvivorTypes', () => {
  beforeAll(async () => {
    directory = await realpath(
      await mkdtemp(path.join(tmpdir(), 'mootant-typecheck-')),
    )
    project = path.join(directory, 'project')
    await writePackage(project, { private: true }, FILES)
    await mkdir(path.join(project, 'node_modules'))
    await symlink(
      locateTypescript(),
      path.join(project, 'node_modules/typescript'),
    )
  })

  afterAll(async () => {
    await rm(directory, { recursive: true, force: true })
  })

  it('turns survivors whose mutant does not type-check into compile errors', async () => {
    let result = createResult(project, [
      [
        replace('src/coupon.ts', 'coupon?.code', {
          replacement: 'coupon.code',
          id: 'chain',
        }),
      ],
      [
        replace('src/coupon.ts', 'coupon?.code', {
          replacement: 'coupon.code',
          id: 'uncovered',
        }),
        'NoCoverage',
      ],
      [replace('src/coupon.ts', "'none'", { replacement: "''", id: 'empty' })],
      [
        replace('src/one.ts', 'return 1', {
          replacement: '',
          kind: 'block',
          id: 'block',
        }),
      ],
      [
        replace('src/one.ts', '[1, 2]', {
          replacement: '[1]',
          kind: 'element',
          id: 'element',
        }),
      ],
      [
        replace('src/one.ts', '1\n}', { replacement: '2\n}', id: 'killed' }),
        'Killed',
      ],
    ])

    let { checked, events } = await check(result)

    expect(readVerdicts(checked)).toStrictEqual({
      block:
        "CompileError TS2355: A function whose declared type is neither 'undefined', 'void', nor 'any' must return a value.",
      element:
        "CompileError TS2322: Type '[number]' is not assignable to type '[number, number]'.",
      chain: "CompileError TS18048: 'coupon' is possibly 'undefined'.",
      uncovered: 'NoCoverage',
      empty: 'Survived',
      killed: 'Killed',
    })
    expect(checked.results[0]).toStrictEqual({
      ...result.results[0],
      message: "TS18048: 'coupon' is possibly 'undefined'.",
      status: 'CompileError',
    })
    expect(events).toStrictEqual([
      { kind: 'typecheck-start', mutants: 4 },
      { kind: 'verdicts', survived: 1, timeout: 0, killed: 1, error: 0 },
    ])
    expect(checked.timing.typecheck).toBeGreaterThan(0)
    expect(checked.timing.total).toBeCloseTo(
      result.timing.total + checked.timing.typecheck!,
    )
    expect(checked.diagnostics).toStrictEqual(result.diagnostics)
  })

  it('checks an expression in parentheses, as the tests ran it', async () => {
    let result = createResult(project, [
      [
        replace('src/pick.ts', 'a && b', {
          replacement: 'a || b',
          id: 'lower',
        }),
      ],
    ])

    let { checked, events } = await check(result)

    expect(readVerdicts(checked)).toStrictEqual({ lower: 'Survived' })
    expect(events).toStrictEqual([{ kind: 'typecheck-start', mutants: 1 }])
  })

  it('checks a quoted JSX attribute value in braces', async () => {
    let result = createResult(project, [
      [
        replace('src/button.tsx', '"large"', {
          replacement: '""',
          id: 'empty',
        }),
      ],
      [
        replace('src/button.tsx', '"large"', {
          replacement: '"small"',
          id: 'small',
        }),
      ],
    ])

    let { checked } = await check(result)

    expect(readVerdicts(checked)).toStrictEqual({
      empty:
        'CompileError TS2322: Type \'""\' is not assignable to type \'"large" | "small"\'.',
      small: 'Survived',
    })
  })

  it('checks a JSX change on the element among children or the element at the root that hosts it', async () => {
    let field = '<Field name="email" required />'
    let form = FILES['src/form.tsx']!.slice(
      FILES['src/form.tsx']!.indexOf('<Form'),
      FILES['src/form.tsx']!.indexOf('</Form>') + 7,
    )
    let result = createResult(project, [
      [
        replace('src/form.tsx', field, {
          replacement: '<Field required />',
          id: 'nameless',
        }),
      ],
      [
        replace('src/form.tsx', field, {
          replacement: '<Field name="email" />',
          id: 'optional',
        }),
      ],
      [
        replace('src/form.tsx', form, {
          replacement: form.replace(' title="Sign in"', ''),
          id: 'untitled',
        }),
      ],
      [
        replace('src/form.tsx', form, {
          replacement: form.replace('Email: ', ''),
          id: 'unlabeled',
        }),
      ],
    ])

    let { checked } = await check(result)

    expect(readVerdicts(checked)).toStrictEqual({
      nameless:
        "CompileError TS2741: Property 'name' is missing in type '{ required: true; }' but required in type '{ name: string; required?: boolean | undefined; }'.",
      untitled:
        "CompileError TS2741: Property 'title' is missing in type '{}' but required in type '{ title: string; }'.",
      unlabeled: 'Survived',
      optional: 'Survived',
    })
  })

  it('keeps the survivors it cannot check', async () => {
    let result = createResult(project, [
      [replace('src/broken.ts', '2', { replacement: "'two'", id: 'broken' })],
      [replace('src/dead.ts', 'false', { replacement: 'true', id: 'dead' })],
      [
        createMutant({
          start: FILES['src/inside.ts']!.indexOf('c > d') + 4,
          end: FILES['src/inside.ts']!.indexOf('c > d') + 5,
          file: 'src/inside.ts',
          replacement: "'d'",
          id: 'joined',
        }),
      ],
      [
        replace('src/coupon.ts', "'none'", {
          replacement: "'none' +",
          id: 'unparsed',
        }),
      ],
      [
        replace('scripts/build.ts', '1', {
          replacement: "'one'",
          id: 'outside',
        }),
      ],
      [replace('src/plain.js', '1', { replacement: "'one'", id: 'script' })],
      [
        createMutant({
          file: 'src/view.vue',
          replacement: '0',
          id: 'vue',
          start: 0,
          end: 1,
        }),
      ],
    ])

    let { checked, events } = await check(result)

    expect(readVerdicts(checked)).toStrictEqual({
      unparsed: 'Survived',
      outside: 'Survived',
      broken: 'Survived',
      joined: 'Survived',
      script: 'Survived',
      dead: 'Survived',
      vue: 'Survived',
    })
    expect(events).toStrictEqual([{ kind: 'typecheck-start', mutants: 5 }])
    expect(checked.diagnostics).toStrictEqual(result.diagnostics)
  })

  it('checks the files after a file with that file as it is on disk', async () => {
    let result = createResult(project, [
      [replace('src/price.ts', '1', { replacement: "'1'", id: 'price' })],
      [
        replace('src/total.ts', 'price * 2', {
          replacement: "'2'",
          id: 'total',
        }),
      ],
    ])

    let { checked } = await check(result)

    expect(readVerdicts(checked)).toStrictEqual({
      total:
        "CompileError TS2322: Type 'string' is not assignable to type 'number'.",
      price: 'Survived',
    })
  })

  it('keeps a survivor whose mutant fails only as tested, as TypeScript follows a forced test only when it is bare', async () => {
    let result = createResult(project, [
      [
        replace('src/cache.ts', '!cache', {
          replacement: 'true',
          id: 'always',
        }),
      ],
    ])

    let { checked } = await check(result)

    expect(readVerdicts(checked)).toStrictEqual({ always: 'Survived' })
  })

  it('leaves out the errors in code a forced test cuts off, and keeps the survivors that force other tests', async () => {
    let greet = FILES['src/greet.ts']!
    let result = createResult(project, [
      [
        createMutant({
          end: greet.indexOf('user ?') + 4,
          start: greet.indexOf('user ?'),
          file: 'src/greet.ts',
          replacement: 'false',
          id: 'ternary',
        }),
      ],
      [
        createMutant({
          start: greet.indexOf('if (user)') + 4,
          end: greet.indexOf('if (user)') + 8,
          file: 'src/greet.ts',
          replacement: 'false',
          id: 'cut',
        }),
      ],
      [replace('src/greet.ts', '!user', { replacement: 'false', id: 'exit' })],
    ])

    let { checked } = await check(result)

    expect(readVerdicts(checked)).toStrictEqual({
      exit: "CompileError TS18048: 'user' is possibly 'undefined'.",
      ternary: 'Survived',
      cut: 'Survived',
    })
  })

  it('checks a true or false only where no test reads it', async () => {
    let flags = FILES['src/flags.ts']!
    let result = createResult(project, [
      [
        createMutant({
          start: flags.indexOf('return true') + 7,
          end: flags.indexOf('return true') + 11,
          file: 'src/flags.ts',
          replacement: 'false',
          id: 'returned',
        }),
      ],
      [
        replace('src/flags.ts', 'user !== undefined', {
          replacement: 'false',
          id: 'alias',
        }),
      ],
    ])

    let { checked } = await check(result)

    expect(readVerdicts(checked)).toStrictEqual({
      returned:
        "CompileError TS2322: Type 'false' is not assignable to type 'true'.",
      alias: 'Survived',
    })
  })

  it('flags only a mutant whose text reports show does not type-check either', async () => {
    replaceMethods(checker => ({
      check: (name, text) =>
        text.includes('(coupon.code)') ?
          {
            reached: ['TS2000: Only in parentheses.'],
            errors: ['TS2000: Only in parentheses.'],
            parsed: true,
          }
        : checker.check(name, text),
    }))
    let result = createResult(project, [
      [
        replace('src/coupon.ts', 'coupon?.code', {
          replacement: 'coupon.code',
          id: 'chain',
        }),
      ],
    ])

    let { checked } = await check(result)

    expect(readVerdicts(checked)).toStrictEqual({
      chain: "CompileError TS18048: 'coupon' is possibly 'undefined'.",
    })

    replaceMethods(() => ({
      check: (_, text) =>
        text.includes('(coupon.code)') ?
          {
            reached: ['TS2000: Only in parentheses.'],
            errors: ['TS2000: Only in parentheses.'],
            parsed: true,
          }
        : { parsed: true, reached: [], errors: [] },
    }))

    let again = await check(result)

    expect(readVerdicts(again.checked)).toStrictEqual({ chain: 'Survived' })
  })

  it('returns the result as it is without survivors in TypeScript files', async () => {
    let result = createResult(project, [
      [replace('src/plain.js', '1', { replacement: "'one'", id: 'script' })],
      [
        replace('src/one.ts', 'return 1', {
          replacement: '',
          kind: 'block',
          id: 'killed',
        }),
        'Killed',
      ],
    ])

    let { checked, events } = await check(result)

    expect(checked).toBe(result)
    expect(events).toStrictEqual([])
  })

  it('returns the result as it is without tsconfig.json', async () => {
    let root = path.join(directory, 'no-config')
    await writePackage(root, { private: true })
    let result = createResult(root, [
      [
        replace('src/one.ts', 'return 1', {
          replacement: '',
          kind: 'block',
          id: 'block',
        }),
      ],
    ])

    let { checked } = await check(result)

    expect(checked).toBe(result)
  })

  it('throws the reason of a signal that aborted before the check, without loading TypeScript', async () => {
    let signal = AbortSignal.abort()
    vi.mocked(loadTypescript).mockClear()
    let result = createResult(project, [
      [
        replace('src/one.ts', 'return 1', {
          replacement: '',
          kind: 'block',
          id: 'block',
        }),
      ],
    ])

    await expect(check(result, signal)).rejects.toBe(signal.reason)
    expect(loadTypescript).not.toHaveBeenCalled()
  })

  it('throws the reason of a signal that aborted while TypeScript loaded', async () => {
    let reason = new Error('Interrupted.')
    let controller = new AbortController()
    vi.mocked(loadTypescript).mockImplementationOnce(() => {
      controller.abort(reason)
      return Promise.resolve({ problem: 'its API is missing.' })
    })
    let result = createResult(project, [
      [
        replace('src/one.ts', 'return 1', {
          replacement: '',
          kind: 'block',
          id: 'block',
        }),
      ],
    ])

    await expect(check(result, controller.signal)).rejects.toBe(reason)
  })

  it('throws the reason of the signal before the next file once the run is aborted, and releases the checker', async () => {
    let { dispose, texts } = spyOnChecker()
    let reason = new Error('Interrupted.')
    let controller = new AbortController()
    let result = createResult(project, [
      [
        replace('src/one.ts', 'return 1', {
          replacement: '',
          kind: 'block',
          id: 'block',
        }),
      ],
    ])

    await expect(
      checkSurvivorTypes(result, {
        report: () => {
          controller.abort(reason)
        },
        signal: controller.signal,
        root: project,
      }),
    ).rejects.toBe(reason)
    expect(texts).not.toHaveBeenCalled()
    expect(dispose).toHaveBeenCalledExactlyOnceWith()
  })

  it('releases the checker when the listener of the run throws', async () => {
    let { dispose, texts } = spyOnChecker()
    let failure = new Error('No progress.')
    let controller = new AbortController()
    let result = createResult(project, [
      [
        replace('src/one.ts', 'return 1', {
          replacement: '',
          kind: 'block',
          id: 'block',
        }),
      ],
    ])

    await expect(
      checkSurvivorTypes(result, {
        report: () => {
          throw failure
        },
        signal: controller.signal,
        root: project,
      }),
    ).rejects.toBe(failure)
    expect(texts).not.toHaveBeenCalled()
    expect(dispose).toHaveBeenCalledExactlyOnceWith()
  })

  it('throws the reason of the signal before the next survivor once the run is aborted', async () => {
    let { dispose, texts } = spyOnChecker()
    let reason = new Error('Interrupted.')
    let controller = new AbortController()
    texts.mockImplementationOnce(() => {
      setImmediate(() => {
        controller.abort(reason)
      })
    })
    let result = createResult(project, [
      [
        replace('src/one.ts', 'return 1', {
          replacement: '',
          kind: 'block',
          id: 'block',
        }),
      ],
    ])

    await expect(check(result, controller.signal)).rejects.toBe(reason)
    expect(texts.mock.calls).toStrictEqual([[FILES['src/one.ts']]])
    expect(dispose).toHaveBeenCalledExactlyOnceWith()
  })

  it('throws the reason of the signal before the next file also after a file it cannot check', async () => {
    let { dispose, texts } = spyOnChecker()
    let reason = new Error('Interrupted.')
    let controller = new AbortController()
    texts.mockImplementationOnce(() => {
      setImmediate(() => {
        controller.abort(reason)
      })
    })
    let result = createResult(project, [
      [replace('src/broken.ts', '2', { replacement: "'two'", id: 'broken' })],
      [
        replace('src/one.ts', 'return 1', {
          replacement: '',
          kind: 'block',
          id: 'block',
        }),
      ],
    ])

    await expect(check(result, controller.signal)).rejects.toBe(reason)
    expect(texts.mock.calls).toStrictEqual([[FILES['src/broken.ts']]])
    expect(dispose).toHaveBeenCalledExactlyOnceWith()
  })

  it('throws the reason of a signal that arrives during the last check', async () => {
    let { dispose, texts } = spyOnChecker()
    let reason = new Error('Interrupted.')
    let controller = new AbortController()
    texts.mockReturnValueOnce(null).mockImplementationOnce(() => {
      setImmediate(() => {
        controller.abort(reason)
      })
    })
    let result = createResult(project, [
      [
        replace('src/one.ts', 'return 1', {
          replacement: '',
          kind: 'block',
          id: 'block',
        }),
      ],
    ])

    await expect(check(result, controller.signal)).rejects.toBe(reason)
    expect(dispose).toHaveBeenCalledExactlyOnceWith()
  })

  it('throws the reason of a signal that ended the compiler before it read the program', async () => {
    let reason = new Error('Interrupted.')
    let controller = new AbortController()
    vi.mocked(loadTypescript).mockResolvedValueOnce({
      createChecker: createInterruptedCall(() => {
        controller.abort(reason)
      }),
    })
    let result = createResult(project, [
      [
        replace('src/one.ts', 'return 1', {
          replacement: '',
          kind: 'block',
          id: 'block',
        }),
      ],
    ])

    await expect(check(result, controller.signal)).rejects.toBe(reason)
  })

  it.each(['find', 'check'])(
    'throws the reason of a signal that ended the compiler in %s',
    async method => {
      let reason = new Error('Interrupted.')
      let controller = new AbortController()
      replaceMethods(() => ({
        [method]: createInterruptedCall(() => {
          controller.abort(reason)
        }),
      }))
      let result = createResult(project, [
        [
          replace('src/one.ts', 'return 1', {
            replacement: '',
            kind: 'block',
            id: 'block',
          }),
        ],
      ])

      await expect(check(result, controller.signal)).rejects.toBe(reason)
    },
  )

  it('warns when the project has no typescript', async () => {
    let root = path.join(directory, 'no-typescript')
    await writePackage(root, { private: true }, { 'tsconfig.json': '{}' })
    let result = createResult(root, [
      [
        replace('src/one.ts', 'return 1', {
          replacement: '',
          kind: 'block',
          id: 'block',
        }),
      ],
      [replace('src/coupon.ts', "'none'", { replacement: "''", id: 'empty' })],
    ])

    let { checked, events } = await check(result)

    expect(readVerdicts(checked)).toStrictEqual({
      block: 'Survived',
      empty: 'Survived',
    })
    expect(events).toStrictEqual([])
    expect(checked.timing.typecheck).toBeTypeOf('number')
    expect(checked.diagnostics).toStrictEqual([
      ...result.diagnostics,
      {
        message: `The types of 2 survivors were not checked, as typescript is not installed in ${root}. Install it, or set "typecheck" to false in "run" to hide this warning.`,
        code: 'typecheck-skipped',
        severity: 'warning',
        column: null,
        file: null,
        line: null,
      },
    ])
  })

  it('warns when tsconfig.json has an error, such as a base it extends that is missing', async () => {
    let root = path.join(directory, 'extending')
    await writePackage(
      root,
      { private: true },
      {
        'tsconfig.json': JSON.stringify({
          extends: './missing.json',
          include: ['src'],
        }),
        'src/one.ts': FILES['src/one.ts']!,
      },
    )
    await mkdir(path.join(root, 'node_modules'))
    await symlink(
      locateTypescript(),
      path.join(root, 'node_modules/typescript'),
    )
    let result = createResult(root, [
      [
        replace('src/one.ts', 'return 1', {
          replacement: '',
          kind: 'block',
          id: 'block',
        }),
      ],
    ])
    let config = path.join(root, 'tsconfig.json')
    let base = path.join(root, 'missing.json').replaceAll('\\', '/')

    let { checked, events } = await check(result)

    expect(readVerdicts(checked)).toStrictEqual({ block: 'Survived' })
    expect(events).toStrictEqual([])
    expect(checked.diagnostics.at(-1)?.message).toBe(
      `The types of 1 survivor were not checked, as TypeScript failed: ${config}: TS5083: Cannot read file '${base}'.`,
    )
  })

  it('warns when TypeScript fails, with the survivors it left', async () => {
    replaceMethods(checker => ({
      check: (name, text) => {
        if (text.includes('[1]')) {
          // eslint-disable-next-line typescript/only-throw-error -- a thrown value that is not an error is read too
          throw 'crashed'
        }
        return checker.check(name, text)
      },
    }))
    let result = createResult(project, [
      [
        replace('src/one.ts', 'return 1', {
          replacement: '',
          kind: 'block',
          id: 'block',
        }),
      ],
      [
        replace('src/one.ts', '[1, 2]', {
          replacement: '[1]',
          kind: 'element',
          id: 'element',
        }),
      ],
      [replace('src/one.ts', '2]', { replacement: '3]', id: 'last' })],
      [
        replace('src/coupon.ts', 'coupon?.code', {
          replacement: 'coupon.code',
          id: 'chain',
        }),
      ],
    ])

    let { checked } = await check(result)

    expect(readVerdicts(checked)).toStrictEqual({
      block:
        "CompileError TS2355: A function whose declared type is neither 'undefined', 'void', nor 'any' must return a value.",
      chain: "CompileError TS18048: 'coupon' is possibly 'undefined'.",
      element: 'Survived',
      last: 'Survived',
    })
    expect(checked.diagnostics.at(-1)?.message).toBe(
      'The types of 2 survivors were not checked, as TypeScript failed: crashed',
    )
  })

  it.each(['find', 'check'] as const)(
    'counts the survivors of every file TypeScript failed on in %s',
    async method => {
      replaceMethods(() => ({
        [method]: () => {
          throw new Error('Out of memory.\n\ngoroutine 1 [running]:')
        },
      }))
      let result = createResult(project, [
        [
          replace('src/one.ts', 'return 1', {
            replacement: '',
            kind: 'block',
            id: 'block',
          }),
        ],
        [
          replace('src/coupon.ts', 'coupon?.code', {
            replacement: 'coupon.code',
            id: 'chain',
          }),
        ],
        [
          replace('src/coupon.ts', "'none'", {
            replacement: "''",
            id: 'empty',
          }),
        ],
      ])

      let { checked } = await check(result)

      expect(readVerdicts(checked)).toStrictEqual({
        block: 'Survived',
        chain: 'Survived',
        empty: 'Survived',
      })
      expect(checked.diagnostics.at(-1)?.message).toBe(
        'The types of 3 survivors were not checked, as TypeScript failed: Out of memory.',
      )
    },
  )
})
