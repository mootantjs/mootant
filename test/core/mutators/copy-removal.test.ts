import { describe, expect, it } from 'vitest'

import { evaluateExpression } from '../../helpers/evaluate-expression'
import { listMutants } from '../../../core/testing/list-mutants'
import { listSkipped } from '../../helpers/list-skipped'

const ID = 'copy-removal'
const MUTATORS = { [ID]: 'on' } as const
const NOT_ARRAY = 'the type hints say the original is not an array'
const NOT_OBJECT = 'the type hints say the original is not an object'
const NULLISH =
  'the type hints say the original may be nullish, which a spread allows but Object.assign rejects'
const ARRAY_LIKE =
  'the original is an iterator or an array-like object, not an array'
const READ_ONLY =
  'the declared type of the original does not allow writes, so it does not type-check'
const GROWING_LOOP =
  'a loop over the original adds to the copy, so it may keep the loop running forever'

describe('copyRemoval', () => {
  it.each([
    ['[...xs].sort(f)', 'xs.sort(f)'],
    ['[...row.items].reverse()', 'row.items.reverse()'],
    ['[...xs].fill(0)', 'xs.fill(0)'],
    ['[...xs].splice(1, 2)', 'xs.splice(1, 2)'],
    ['[...xs].copyWithin(1, 0)', 'xs.copyWithin(1, 0)'],
    ['[...xs].shift()', 'xs.shift()'],
    ['Array.from(xs).sort(f)', 'xs.sort(f)'],
    ['[...a || b].reverse()', '(a || b).reverse()'],
    ['xs.toSorted(f)', 'xs.sort(f)'],
    [
      'function f() { let xs = [1]; xs = other; return xs.toSorted() }',
      'function f() { let xs = [1]; xs = other; return xs.sort() }',
    ],
    [
      'function f() { var xs = [1]; return xs.toSorted() }',
      'function f() { var xs = [1]; return xs.sort() }',
    ],
    [
      "declare const xs = 'cba'; function f() { return [...xs].sort() }",
      "declare const xs = 'cba'; function f() { return xs.sort() }",
    ],
    ['xs.toReversed()', 'xs.reverse()'],
    ['xs?.toReversed().join()', 'xs?.reverse().join()'],
    ['let a = { ...o, k: v }', 'let a = Object.assign(o, { k: v })'],
    ['let a = {...o, x, y}', 'let a = Object.assign(o, {x, y})'],
    ['let a = { ...load(), x }', 'let a = Object.assign(load(), { x })'],
    [
      'let a = { ...base, k: 1 } as Options',
      'let a = Object.assign(base, { k: 1 }) as Options',
    ],
    ['let a = { ...xs.map(f), k }', 'let a = Object.assign(xs.map(f), { k })'],
    ['const next = [...xs]; next.sort(f)', 'const next = xs; next.sort(f)'],
    ['let next = [...xs]; next[0] = 2', 'let next = xs; next[0] = 2'],
    [
      'const next = [...xs]; export { next }; next.push(1)',
      'const next = xs; export { next }; next.push(1)',
    ],
    [
      'function f(items) { function add() { copy.push(1) } let copy = [...items]; add(); return copy }',
      'function f(items) { function add() { copy.push(1) } let copy = items; add(); return copy }',
    ],
    [
      'function f(make) { let copy = [...make(() => copy.push(1))]; return copy }',
      'function f(make) { let copy = make(() => copy.push(1)); return copy }',
    ],
    ['const c = structuredClone(o); c.n++', 'const c = o; c.n++'],
    ['let c = structuredClone(o); delete c.x', 'let c = o; delete c.x'],
    ['structuredClone(o).a.b = x', 'o.a.b = x'],
    ['structuredClone(xs).items.push(1)', 'xs.items.push(1)'],
    ['structuredClone(date).setDate(1)', 'date.setDate(1)'],
    ['structuredClone(state).names.set(id, name)', 'state.names.set(id, name)'],
    [
      'let next = structuredClone(selected); next.add(id)',
      'let next = selected; next.add(id)',
    ],
    ['structuredClone(items.filter(ok))[0].v = 1', 'items.filter(ok)[0].v = 1'],
    [
      'structuredClone(Object.fromEntries(pairs)).a.b = 1',
      'Object.fromEntries(pairs).a.b = 1',
    ],
    [
      'function f(x: number[]) { structuredClone(x).sort() }',
      'function f(x: number[]) { x.sort() }',
    ],
    [
      'function f(x: { v: number }) { structuredClone(x).v++ }',
      'function f(x: { v: number }) { x.v++ }',
    ],
    [
      'function f(xs: readonly { v: number }[]) { structuredClone(xs)[0].v = 1 }',
      'function f(xs: readonly { v: number }[]) { xs[0].v = 1 }',
    ],
    [
      'function f() { const x = load(); return [...x].sort() }',
      'function f() { const x = load(); return x.sort() }',
    ],
    [
      'function f() { const x = [1]; save(x); return x.toSorted() }',
      'function f() { const x = [1]; save(x); return x.sort() }',
    ],
    [
      'function f() { const x = [1]; return () => x.toSorted() }',
      'function f() { const x = [1]; return () => x.sort() }',
    ],
    [
      'function f() { let a = { n: 1, getN }; let b = { ...a, n: 2 }; save(a.getN()); return b }',
      'function f() { let a = { n: 1, getN }; let b = Object.assign(a, { n: 2 }); save(a.getN()); return b }',
    ],
    [
      'function f() { const {x} = obj; return x.toSorted() }',
      'function f() { const {x} = obj; return x.sort() }',
    ],
    [
      'function f(...xs) { return () => xs.toSorted() }',
      'function f(...xs) { return () => xs.sort() }',
    ],
    [
      'function f(...[a, b]) { return a.toSorted() }',
      'function f(...[a, b]) { return a.sort() }',
    ],
    ['for (const x of rows) x.toSorted()', 'for (const x of rows) x.sort()'],
    ['const x = [1]; x.toSorted()', 'const x = [1]; x.sort()'],
    [
      'function f() { const xs = [3, , 1]; return xs.toReversed() }',
      'function f() { const xs = [3, , 1]; return xs.reverse() }',
    ],
    [
      'function f(buf) { return buf.slice(1).toReversed() }',
      'function f(buf) { return buf.slice(1).reverse() }',
    ],
    ['[...buf.slice(1)].reverse()', 'buf.slice(1).reverse()'],
    [
      'function f() { const o: any = { a: 1 }; return [...o].sort() }',
      'function f() { const o: any = { a: 1 }; return o.sort() }',
    ],
    [
      'function f() { const a: any = [1]; return { ...a, k } }',
      'function f() { const a: any = [1]; return Object.assign(a, { k }) }',
    ],
    [
      'function f(...rest: any) { return { ...rest, k } }',
      'function f(...rest: any) { return Object.assign(rest, { k }) }',
    ],
    [
      'function f(o) { return [..._.keys(o)].sort() }',
      'function f(o) { return _.keys(o).sort() }',
    ],
    [
      'function f(node) { return [...node.children].reverse() }',
      'function f(node) { return node.children.reverse() }',
    ],
    [
      'function f(xs: number[]) { return [...xs].sort() }',
      'function f(xs: number[]) { return xs.sort() }',
    ],
    [
      'function f(xs: number[] | null) { return xs?.toSorted() }',
      'function f(xs: number[] | null) { return xs?.sort() }',
    ],
    [
      'function f(xs: Array<number>) { return xs.toSorted() }',
      'function f(xs: Array<number>) { return xs.sort() }',
    ],
    [
      'function f(xs: lib.Iterable<number>) { return [...xs].sort() }',
      'function f(xs: lib.Iterable<number>) { return xs.sort() }',
    ],
    [
      'type ReadonlyArray<T> = T[]; function f(xs: ReadonlyArray<number>) { return xs.toSorted() }',
      'type ReadonlyArray<T> = T[]; function f(xs: ReadonlyArray<number>) { return xs.sort() }',
    ],
    [
      'function f(xs) { return [...xs as readonly number[] as number[]].sort() }',
      'function f(xs) { return (xs as readonly number[] as number[]).sort() }',
    ],
  ])('updates the original in %s', async (code, expected) => {
    let { mutants } = await listMutants({ mutators: MUTATORS, code })
    expect(mutants.map(mutant => mutant.code)).toStrictEqual([expected])
  })

  it.each([
    [
      'function f(date: Date) { let start = new Date(date); start.setDate(1); return start }',
      'new Date(date)',
      'date',
    ],
    [
      'function f(date: Date) { return new Date(date).setHours(0, 0, 0, 0) }',
      'new Date(date)',
      'date',
    ],
    [
      'function f(date: Date) { let start = new Date(+date); start.setDate(1); return start }',
      'new Date(+date)',
      'date',
    ],
    [
      'function f(date: Date) { return new Date(date.valueOf()).setDate(1) }',
      'new Date(date.valueOf())',
      'date',
    ],
    [
      'let start = new Date(date.getTime()); start.setDate(1)',
      'new Date(date.getTime())',
      'date',
    ],
    [
      'function f(date: Date) { let start = new Date(date); return () => start.setDate(1) }',
      'new Date(date)',
      'date',
    ],
    [
      'function f(date: Date) { return () => { let start = new Date(date); start.setDate(1); return start } }',
      'new Date(date)',
      'date',
    ],
    [
      'function f(date: Date) { let start = new Date(date); start?.setDate(1); return start }',
      'new Date(date)',
      'date',
    ],
    [
      'let start = new Date(range?.start.getTime()); start.setDate(1)',
      'new Date(range?.start.getTime())',
      'range?.start',
    ],
    [
      'new Date(range?.start.getTime()).setDate(1)',
      'new Date(range?.start.getTime())',
      '(range?.start)',
    ],
    [
      'new Date((start ?? end).getTime()).setDate(1)',
      'new Date((start ?? end).getTime())',
      '(start ?? end)',
    ],
    [
      'new Date(new Clock(zone).getTime()).setDate(1)',
      'new Date(new Clock(zone).getTime())',
      '(new Clock(zone))',
    ],
    [
      'function f(date?: Date) { return new Date(date).setDate(1) }',
      'new Date(date)',
      'date',
    ],
    [
      'class Day extends Date { first() { let day = new Date(this.getTime()); day.setDate(1); return day } }',
      'new Date(this.getTime())',
      'this',
    ],
    [
      'function f(selected: Set<string>, id: string) { let next = new Set(selected); next.add(id); return next }',
      'new Set(selected)',
      'selected',
    ],
    [
      'function f(names: Map<string, string>, id: string) { let next = new Map(names); next.set(id, id); return next }',
      'new Map(names)',
      'names',
    ],
    [
      'class Store { ids = new Set<string>(); add(id: string) { let next = new Set<string>(this.ids); next.add(id); this.ids = next } }',
      'new Set<string>(this.ids)',
      'this.ids',
    ],
    [
      'function f(ids: Set<string> | null) { return new Set(ids!).add("a") }',
      'new Set(ids!)',
      '(ids!)',
    ],
    [
      'function f(date: Readonly<Date>) { return new Date(date).setDate(1) }',
      'new Date(date)',
      'date',
    ],
    [
      'function f(ids: Readonly<Set<string>>) { return new Set(ids).add("a") }',
      'new Set(ids)',
      'ids',
    ],
    [
      'function f(names: Readonly<Map<string, string>>) { return new Map(names).set("a", "b") }',
      'new Map(names)',
      'names',
    ],
  ])('updates the date, map or set in %s', async (code, copy, original) => {
    let { mutants } = await listMutants({ mutators: MUTATORS, code })
    expect(mutants.map(mutant => mutant.code)).toStrictEqual([
      code.replace(copy, original),
    ])
  })

  it.each([
    [
      'Date',
      [
        'setUTCMilliseconds',
        'setMilliseconds',
        'setUTCFullYear',
        'setUTCMinutes',
        'setUTCSeconds',
        'setFullYear',
        'setUTCHours',
        'setUTCMonth',
        'setMinutes',
        'setSeconds',
        'setUTCDate',
        'setHours',
        'setMonth',
        'setDate',
        'setTime',
        'setYear',
      ],
    ],
    ['Map', ['getOrInsertComputed', 'getOrInsert', 'delete', 'clear', 'set']],
    ['Set', ['delete', 'clear', 'add']],
  ])('sees every method that writes into a %s', async (type, methods) => {
    let calls = methods.map(method => `new ${type}(x).${method}(y)`)
    let { mutants } = await listMutants({
      code: `function f(x: ${type}) { ${calls.join('; ')} }`,
      mutators: MUTATORS,
    })
    expect(mutants.map(mutant => mutant.replacement)).toStrictEqual(
      methods.map(() => 'x'),
    )
  })

  it.each([
    [
      'function f(date) { let start = new Date(date.getTime()); start.setDate(1); return start }',
      'new Date(date.getTime())',
      'date',
    ],
    [
      'let ids = new Set(); function f(id) { let next = new Set(ids); next.add(id); ids = next }',
      'new Set(ids)',
      'ids',
    ],
    [
      'let names = new Map(); function f(id) { let next = new Map(names); next.set(id, id); names = next }',
      'new Map(names)',
      'names',
    ],
  ])('needs no types in %s', async (code, copy, original) => {
    let { mutants } = await listMutants({
      filename: 'example.js',
      mutators: MUTATORS,
      code,
    })
    expect(mutants.map(mutant => mutant.code)).toStrictEqual([
      code.replace(copy, original),
    ])
  })

  it('changes the argument and keeps the result', async () => {
    let code =
      'date => { let start = new Date(date.getTime()); start.setDate(1); return start }'
    let { mutants } = await listMutants({
      filename: 'example.js',
      mutators: MUTATORS,
      code,
    })
    let results = [code, mutants[0]!.code].map(text => {
      let date = new Date(2024, 1, 15)
      let [start] = evaluateExpression(`(${text})(date)`, ['date'], [[date]])
      return { start, date }
    })
    expect(results).toStrictEqual([
      { start: new Date(2024, 1, 1), date: new Date(2024, 1, 15) },
      { start: new Date(2024, 1, 1), date: new Date(2024, 1, 1) },
    ])
  })

  it.each([
    'const a = []; const out = []; for (let i = 0; i < 2; i++) { const next = [...a]; next.push(i); out.push(next) } return out',
    'for (const a = []; more(); ) save([...a].sort())',
    'const a = []; for (const i of rows) save([...a].push(i))',
    'const a = []; for (const i in rows) save([...a].push(i))',
    'const a = []; while (more()) save([...a].sort())',
    'const a = []; do save([...a].sort()); while (more())',
    'for (const row of rows) { const a = row.map(f); while (more()) save([...a].sort()) }',
    'const a = []; return class { items = [...a].sort() }',
    'const a = []; return class { accessor items = [...a].sort() }',
  ])('keeps a copy whose only read can repeat in %s', async body => {
    let code = `function f() { ${body} }`
    let { mutants } = await listMutants({ mutators: MUTATORS, code })
    expect(mutants.map(mutant => mutant.code)).toStrictEqual([
      code.replace('[...a]', 'a'),
    ])
  })

  it.each([
    '[...xs]',
    '[...xs, x].sort()',
    '[x].sort()',
    '[...xs].slice()',
    '[...xs].map(fn)',
    'const next = [...xs]; next[0].v++',
    'const next = [...xs]; next[push](1)',
    'const next = [...xs]; run(next.sort)',
    'const next = [...xs]; rows[next] = 1',
    'const next = [...xs]; first = next[0]',
    'const next = [...xs]; save(next[0] + 1)',
    'const next = [...xs]; save(-next[0])',
    'let [first] = [...xs]; first.push(1)',
    'const next = [...xs]; save(next)',
    'let next = [...xs]; next = ys; next.pop()',
    'let copy = [...items].map(x => { copy.push(x); return x })',
    'function f(Array) { return Array.from(xs).sort() }',
    'function f(Object) { return { ...x, a } }',
    'function f(structuredClone) { structuredClone(obj).v++ }',
    'Array.from(set, mapper).sort()',
    'Array.from(...args).sort()',
    'structuredClone(x, { transfer }).y++',
    'structuredClone(x)',
    'delete x.toSorted()',
    'x["toSorted"]()',
    'x.slice().sort()',
    'let a = {...obj}',
    'let b = {...obj, ...other}',
    'let c = {...obj, method() {}}',
    'let d = {...obj, get x() { return value }}',
    'let e = {x, ...obj}',
    'let f = { ...base, k: 1 } as const',
    'let g = <const>({ ...base, k: 1 })',
    'const x = [...xs]; type T = typeof x',
    'class X { #toSorted() {}; f() { this.#toSorted() } }',
  ])('leaves %s alone', async code => {
    let { mutants } = await listMutants({ mutators: MUTATORS, code })
    expect(mutants).toStrictEqual([])
  })

  it.each([
    'function f(iso: string) { return new Date(iso).setDate(1) }',
    'function f(time: number) { return new Date(time).setDate(1) }',
    'function f(date: Date | string) { return new Date(date).setDate(1) }',
    'function f(ids: string[]) { return new Set(ids).add("a") }',
    'function f(entries: [string, string][]) { return new Map(entries).set("a", "b") }',
    'function f(ids: Set<[string, string]>) { return new Map(ids).set("a", "b") }',
    'function f(ids: ReadonlySet<string>) { return new Set(ids).add("a") }',
    'function f(names: ReadonlyMap<string, string>) { return new Map(names).set("a", "b") }',
    'new Date(date).setDate(1)',
    'new Date(+date).setDate(1)',
    'new Date(date.valueOf()).setDate(1)',
    'new Date(date[getTime]()).setDate(1)',
    'new Date(getTime()).setDate(1)',
    'new Date(date.getTime() + 1).setDate(1)',
    'new Set(date.getTime()).add(id)',
    'new Cart(items).add(item)',
    'new Set(ids).add(id)',
    'function f(date: Date) { return new Date(-date).setDate(1) }',
    'class Day extends Date { first() { return new Date(super.getTime()).setDate(1) } }',
    'class Clock { #getTime() { return 1 } now() { return new Date(this.#getTime()).setDate(1) } }',
    'function f(date: Date) { return new Date(date) }',
    'function f(date: Date) { return new Date(date).getDate() }',
    'function f(ids: Set<string>) { let copy = new Set(ids); return copy.has("a") }',
    'new Date().setDate(1)',
    'new Date(...parts).setDate(1)',
    'new Date(date.getTime(), 1).setDate(1)',
    'new time.Date(date.getTime()).setDate(1)',
    'function f(Date) { return new Date(date.getTime()).setDate(1) }',
  ])('gives no candidate in %s', async code => {
    let result = await listMutants({ mutators: MUTATORS, skipped: true, code })
    expect(result).toMatchObject({ mutants: [], skipped: [] })
  })

  it.each([
    '[...[1, 2]].sort()',
    'function f(items: number[]) { return items.slice().toSorted() }',
    'function f() { let xs = [1]; return [...xs].sort() }',
    'let x = { ...{ v: 1 }, a }',
    'items.map(f).toSorted()',
    'function f(xs) { return xs.map(g).toSorted() }',
    '[...items.filter(ok)].sort()',
    '[...xs?.map(f)].sort()',
    'function f() { const xs = [2, 1]; return xs.toReversed() }',
    'function f() { const xs = items.map(fn); return [...xs].sort() }',
    'function f() { while (more()) { const a = []; save([...a].sort()) } }',
    'function f() { const a = []; for (let x = a.toSorted(); more(); ) save(x) }',
    'function f() { const a = []; for (let x of a.toSorted()) save(x) }',
    'function f() { const a = []; for (let x in a.toSorted()) save(x) }',
    'function f() { const a = []; return class { static items = a.toSorted() } }',
    'function f(...xs) { return xs.toSorted() }',
    'Object.keys(o).toSorted()',
    'Object.values(o).toReversed()',
    '[...Object.entries(o)].sort()',
    'Object.getOwnPropertyNames(o).toSorted()',
    's.split(",").toSorted()',
    'xs.concat(ys).toSorted()',
    'xs.flat().toSorted()',
    'xs.flatMap(f).toSorted()',
    'xs.toSpliced(0, 1).toSorted()',
    'xs.with(0, 1).toSorted()',
    'Array.from(m.keys()).toSorted()',
    'Array.of(a, b).toSorted()',
    '[...JSON.parse(raw)].sort()',
    '[...structuredClone(xs)].sort()',
    'let x = { ...Object.fromEntries(pairs), a }',
    'let x = { ...JSON.parse(raw), a }',
    'new Date(new Date(iso)).setDate(1)',
    'new Set(new Set()).add(id)',
    'new Map(new Map()).set(id, name)',
    'function f() { let now = new Date(); let end = new Date(now); end.setDate(1); return end }',
    'function f() { let ids = new Set(); let next = new Set(ids); next.add(1); return next }',
    'function f() { let today = new Date(); let target = new Date(today); target.setDate(today.getDate() + 1); return target }',
    'function f() { let today = new Date(); let target = new Date(today.getTime()); let day = today.getDate(); target.setDate(day + 1); return target }',
    'function f() { let today = new Date(); return new Date(today).setDate(today.getDate() + 1) }',
  ])('reports an unshared input in %s', code => {
    expect(listSkipped(ID, code)).toStrictEqual([
      expect.stringContaining('(equivalent fresh-copy)'),
    ])
  })

  it.each([
    'let target = new Date(today); target.setDate(1); return today.getDate()',
    'let target = new Date(today); target.setDate(+today); return target',
    'let target = new Date(today); target.setDate(1); return () => today.getDate()',
    'let read = () => today.getDate(); let target = new Date(today); target.setDate(1); return read()',
    'let target = new Date(today); target.setDate(1); return { today, target }',
    'let target = new Date(today); today.setMonth(1); target.setDate(1); return target',
    'let days = calendar.getDays([today]); let target = new Date(today); target.setDate(1); return days',
    'let target = new Date(today); change(); let day = today.getDate(); return [day, target]; function change() { target.setDate(1) }',
    'let target = new Date(today); save(target, today.getDate()); target.setDate(1)',
    'let target = new Date(today); while (more()) target.setDate(today.getDate() + 1)',
    'let target = new Date(today); @log(today.getDate()) class Row {} target.setDate(1)',
  ])('keeps a copy of a new date that is read again in %s', async body => {
    let code = `function f() { let today = new Date(); ${body} }`
    let { mutants } = await listMutants({ mutators: MUTATORS, code })
    expect(mutants.map(mutant => mutant.code)).toStrictEqual([
      code.replace('new Date(today)', 'today'),
    ])
  })

  it.each([
    'function f(ids: Set<string>) { let next = new Set(ids); for (let id of ids) next.add(parent(id)); return next }',
    'function f(ids: Set<string>) { let next = new Set(ids); ids.forEach(id => next.add(parent(id))); return next }',
    'function f(ids: Set<string>) { ids.forEach(id => { save(new Set(ids).add(parent(id))) }) }',
    'function f(names: Map<string, string>) { let next = new Map(names); for (let name of names.values()) walk(name, id => { next.set(id, name) }); return next }',
    'let next = [...xs]; for (let x of xs) next.push(x + 1)',
    'let next = Array.from(row.items); for (let [index, item] of row.items.entries()) next.unshift(index)',
    'let next = xs.toSorted(); for (let x of xs) next.push(x + 1)',
    'let next = structuredClone(cart); for (let item of cart.items) next.items.push(item)',
    'let next = structuredClone(ids); ids?.forEach(id => next.add(parent(id)))',
    'let next = structuredClone(names); for (let [id] of names) next.getOrInsert(parent(id), id)',
    'let next = structuredClone(names); for (let id of names.keys()) next.getOrInsertComputed(parent(id), f)',
  ])('skips a loop that would grow what it goes over in %s', async code => {
    let options = { mutators: MUTATORS, skipped: true, code }
    let { mutants, skipped } = await listMutants(options)
    expect(mutants).toStrictEqual([])
    expect(skipped).toStrictEqual([
      expect.objectContaining({ reason: GROWING_LOOP, rule: 'loop-running' }),
    ])
    let withTimeouts = await listMutants({
      ...options,
      settings: { timeouts: true },
    })
    expect(withTimeouts.mutants).toHaveLength(1)
    expect(withTimeouts.skipped).toStrictEqual([])
  })

  it.each([
    'xs.forEach(x => next.push(x))',
    'for (let y of ys) next.push(y)',
    'for (let y of ys.values()) next.push(y)',
    'for (let x of xs.slice()) next.push(x)',
    'for (let x of [...xs]) next.push(x)',
    'for (let x of xs) next.pop()',
    'for (let x of xs) next[push] = x',
    'for (let index in xs) next.push(index)',
  ])('keeps a copy whose loop ends in %s', async loop => {
    let code = `let next = [...xs]; ${loop}`
    let { mutants } = await listMutants({ mutators: MUTATORS, code })
    expect(mutants.map(mutant => mutant.code)).toStrictEqual([
      code.replace('[...xs]', 'xs'),
    ])
  })

  it.each([
    ['[...new Set(xs)].sort()', NOT_ARRAY],
    ['Array.from("abc").reverse()', NOT_ARRAY],
    ['let f = {...[], k}', NOT_OBJECT],
    ['let g = {...(null as null), k}', NOT_OBJECT],
    [
      'function f(x: string) { structuredClone(x).v++ }',
      'the type hints say the original is neither an object nor an array',
    ],
    ['function f(o?: { a: number }) { return { ...o, k } }', NULLISH],
    ['function f(o: Style | undefined) { return { ...o, k } }', NULLISH],
    [
      'function f(ids?: Set<string>) { let next = new Set(ids); ids?.forEach(id => next.add(parent(id))); return next }',
      'the type hints say the original may be nullish, which new Set allows but a write does not',
    ],
    [
      'function f(names: Map<string, string> | null) { return new Map(names).set("a", "b") }',
      'the type hints say the original may be nullish, which new Map allows but a write does not',
    ],
    ['[...map.keys()].sort()', ARRAY_LIKE],
    ['Array.from(params.entries()).sort()', ARRAY_LIKE],
    ['[...text.matchAll(re)].reverse()', ARRAY_LIKE],
    ['[...document.querySelectorAll("a")].reverse()', ARRAY_LIKE],
    ['[...node.getElementsByClassName("a")].reverse()', ARRAY_LIKE],
    ['[...node?.childNodes].reverse()', ARRAY_LIKE],
    ['function f() { return [...arguments].sort() }', ARRAY_LIKE],
    ['function f(xs: readonly number[]) { return xs.toSorted() }', READ_ONLY],
    [
      'function f(xs?: (readonly number[]) | null) { return xs?.toSorted() }',
      READ_ONLY,
    ],
    [
      'function f(xs: ReadonlyArray<number>) { return [...xs].sort() }',
      READ_ONLY,
    ],
    [
      'function f(xs: Readonly<number[]>) { return Array.from(xs).sort() }',
      READ_ONLY,
    ],
    [
      'function f(xs: number[] | Iterable<number>) { return [...xs].sort() }',
      READ_ONLY,
    ],
    [
      'function f(nodes: NodeListOf<Element>) { const copy = [...nodes]; copy.reverse(); return copy }',
      READ_ONLY,
    ],
    [
      'function f(...xs: readonly number[]) { return xs.toSorted() }',
      READ_ONLY,
    ],
    [
      'function f(xs: readonly number[] = []) { return [...xs].sort() }',
      READ_ONLY,
    ],
    ['const xs = [3, 1, 2] as const; export let s = xs.toSorted()', READ_ONLY],
    [
      'function f() { const xs = load() as readonly number[]; return [...xs].sort() }',
      READ_ONLY,
    ],
    ['function f(xs) { return [...<readonly number[]>xs].sort() }', READ_ONLY],
    [
      'function f(xs) { return [...(xs as readonly number[])!].sort() }',
      READ_ONLY,
    ],
    [
      'function f(xs) { return [...((xs as ReadonlyArray<number>) satisfies object)].sort() }',
      READ_ONLY,
    ],
  ])('skips the change of %s as noise', async (code, reason) => {
    let { skipped } = await listMutants({
      mutators: MUTATORS,
      skipped: true,
      code,
    })
    expect(skipped).toStrictEqual([
      expect.objectContaining({ rule: 'receiver-type', reason }),
    ])
  })

  it.each(['example.jsx', 'example.tsx', 'example.vue'])(
    'works in %s',
    async filename => {
      let code =
        filename === 'example.vue' ?
          '<script>const x = [...xs].sort()</script>'
        : '<p>{[...xs].sort()}</p>'
      let { mutants } = await listMutants({
        mutators: MUTATORS,
        filename,
        code,
      })
      expect(mutants.map(mutant => mutant.code)).toStrictEqual([
        code.replace('[...xs]', 'xs'),
      ])
    },
  )

  it.each([
    [
      'example.vue',
      '<script setup>\nconst o = { ...base, k: 1 }\nconst s = [...xs].sort()\nconst t = new Date(day.getTime()).setDate(1)\n</script>',
    ],
    [
      'example.svelte',
      '<script>\nconst o = { ...base, k: 1 }\nconst s = [...xs].sort()\nconst t = new Date(day.getTime()).setDate(1)\n</script>',
    ],
    [
      'example.astro',
      '---\nconst o = { ...base, k: 1 }\nconst s = [...xs].sort()\nconst t = new Date(day.getTime()).setDate(1)\n---',
    ],
  ])('changes every copy but object spreads in %s', async (filename, code) => {
    let { mutants } = await listMutants({
      mutators: MUTATORS,
      filename,
      code,
    })
    expect(mutants.map(mutant => mutant.replacement)).toStrictEqual([
      'xs',
      'day',
    ])
  })

  it.each(['recommended', 'strict'])(
    'keeps the other copy mutants in %s',
    async preset => {
      let { mutants, skipped } = await listMutants({
        code: 'let a = [...xs].sort(), b = xs.toSorted(), c = xs.slice().sort(), d = { ...obj, v }',
        extends: [preset],
        skipped: true,
      })
      expect(
        mutants
          .filter(change => change.mutator === ID)
          .map(change => change.replacement),
      ).toStrictEqual(['xs', 'xs.sort()', 'Object.assign(obj, { v })'])
      expect(mutants.map(change => change.mutator)).toEqual(
        expect.arrayContaining([
          'method-call',
          'array-element',
          'object-property',
        ]),
      )
      expect(skipped).not.toContainEqual(
        expect.objectContaining({ rule: 'duplicate' }),
      )
    },
  )

  it.each(['recommended', 'strict'])(
    'gives each change of a date, map or set once in %s',
    async preset => {
      let { mutants, skipped } = await listMutants({
        code: [
          'export function f(date: Date, ids: Set<string>, names: Map<string, string>) {',
          '  let start = new Date(date.getTime())',
          '  start.setDate(1)',
          '  let end = new Date(date).setHours(0, 0, 0, 0)',
          '  let next = new Set(ids)',
          '  next.add("a")',
          '  let copy = new Map(names)',
          '  copy.set("a", "b")',
          '  return [start, end, next, copy].toReversed()',
          '}',
        ].join('\n'),
        extends: [preset],
        skipped: true,
      })
      expect(
        mutants
          .filter(change => change.mutator === ID)
          .map(change => change.replacement),
      ).toStrictEqual(['date', 'date', 'ids', 'names'])
      let codes = mutants.map(change => change.code)
      expect(codes).toStrictEqual([...new Set(codes)])
      expect(skipped).not.toContainEqual(
        expect.objectContaining({ rule: 'duplicate' }),
      )
    },
  )
})
