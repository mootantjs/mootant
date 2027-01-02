import { describe, expect, it } from 'vitest'
import * as svelte from 'svelte/compiler'
import * as vue from '@vue/compiler-dom'

import type { TemplateCompilers } from '../../../types/source/template-compilers'

import { findTypeArgumentEnds } from '../../../core/instrument/find-type-argument-ends'
import { parseSource } from '../../../core/parser/parse-source'

/**
 * Finds the operands of a file and reads the nodes that are called at each of
 * them.
 *
 * @param file - Name of the file.
 * @param source - Text of the file.
 * @param compilers - Compilers of component templates; none when omitted.
 * @returns For each operand, its offset and the texts of the nodes called
 *   there, shortest first.
 */
function readOperands(
  file: string,
  source: string,
  compilers?: TemplateCompilers,
): [number, string[]][] {
  return [...findTypeArgumentEnds(parseSource(file, source, compilers))].map(
    ([start, ends]) => [
      start,
      [...ends]
        .toSorted((left, right) => left - right)
        .map(end => source.slice(start, end)),
    ],
  )
}

describe('findTypeArgumentEnds', () => {
  it('finds the right operands of a lone >, >> and >>> in TypeScript', () => {
    let source = [
      'f(a < b, c > d.e)',
      'g(p >= q, r >> s, t >>> u, v => w, <T>z, m > (n), o >>= k)',
    ].join('\n')

    expect(readOperands('example.ts', source)).toStrictEqual([
      [source.indexOf('d.e'), []],
      [source.indexOf('s,'), []],
      [source.indexOf('u,'), []],
      [source.indexOf('(n)'), []],
    ])
  })

  it('finds the nodes that are called or tag a template at an operand, through the wrappers around them', () => {
    let source = [
      'f(a > g()(b), a > h!!(b), a > i?.(b), a > j`b`)',
      'f(a > k.l(b), a > (m)(b), a > n + o(b), a > new p()(b))',
      'f(a > q!.r(b), a > s! + 1, a > t<u>?.(b))',
    ].join('\n')

    expect(
      readOperands('example.ts', source).map(([, texts]) => texts),
    ).toStrictEqual([
      ['g', 'g()'],
      ['h', 'h!', 'h!!'],
      ['i'],
      ['j'],
      ['k.l'],
      ['(m)'],
      [],
      ['new p()'],
      ['q!.r'],
      [],
      ['t', 't<u>'],
    ])
  })

  it('finds nothing in JavaScript', () => {
    expect(readOperands('example.js', 'f(a < b, c > d)')).toStrictEqual([])
  })

  it('finds the operands in TypeScript of a component and of its template with the compilers', () => {
    let vueSource = [
      '<script setup lang="ts">f(a < b, c > d)</script>',
      '<template><p :a="g(a < b, c > e)">{{ h(i > j) }}</p></template>',
    ].join('\n')
    let svelteSource =
      '<script lang="ts">f(a < b, c > d)</script>\n{g(a < b, c > e)}'
    let compilers = { svelte, vue }

    expect([
      ...findTypeArgumentEnds(
        parseSource('Example.vue', vueSource, compilers),
      ).keys(),
    ]).toStrictEqual([
      vueSource.indexOf('d)'),
      vueSource.indexOf('e)'),
      vueSource.indexOf('j)'),
    ])
    expect([
      ...findTypeArgumentEnds(
        parseSource('Example.svelte', svelteSource, compilers),
      ).keys(),
    ]).toStrictEqual([svelteSource.indexOf('d)'), svelteSource.indexOf('e)')])
    expect([
      ...findTypeArgumentEnds(parseSource('Example.vue', vueSource)).keys(),
    ]).toStrictEqual([vueSource.indexOf('d)')])
    expect([
      ...findTypeArgumentEnds(
        parseSource('Example.svelte', svelteSource, {
          svelte: null,
          vue,
        }),
      ).keys(),
    ]).toStrictEqual([svelteSource.indexOf('d)')])
    expect([
      ...findTypeArgumentEnds(
        parseSource(
          'Example.vue',
          '<script setup>f(a)</script>\n<template>{{ h(i > j) }}</template>',
          compilers,
        ),
      ).keys(),
    ]).toStrictEqual([])
  })

  it('finds the called nodes of a template', () => {
    let source = '<script lang="ts">let a = 1</script>\n{f(a > g()(b))}'

    expect(
      readOperands('Example.svelte', source, { svelte, vue }),
    ).toStrictEqual([[source.indexOf('g()(b)'), ['g', 'g()']]])
  })
})
