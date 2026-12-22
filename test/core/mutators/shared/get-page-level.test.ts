import { describe, expect, it } from 'vitest'

import { getPageLevel } from '../../../../core/mutators/shared/get-page-level'
import { createTestFile } from '../../../helpers/create-test-file'

/**
 * Reads whether the header of a snippet is at the level of the page.
 *
 * @param source - JSX of the snippet, with one `<header />`.
 * @returns What the elements around the header show.
 */
function read(source: string): boolean | null {
  let { sourceCode, find } = createTestFile(`x = ${source}`, 'example.tsx')
  return getPageLevel(find('JSXOpeningElement', '<header />'), sourceCode)
}

describe('getPageLevel', () => {
  it.each<[string, boolean | null]>([
    ['<header />', null],
    ['<div><header /></div>', null],
    ['<ui.Main><header /></ui.Main>', null],
    ['<body><header /></body>', true],
    ['<html><body><div><header /></div></body></html>', true],
    ['<body><svg:g><header /></svg:g></body>', true],
    ['<body><Layout><header /></Layout></body>', null],
    ['<body><div><ui.Shell><header /></ui.Shell></div></body>', null],
    ['<body><main><header /></main></body>', false],
    ['<article><Card><header /></Card></article>', false],
    ['<article><header /></article>', false],
    ['<aside><header /></aside>', false],
    ['<main><header /></main>', false],
    ['<nav><header /></nav>', false],
    ['<section><div><header /></div></section>', false],
    ['<nav>{links.map(() => <header />)}</nav>', false],
    ['<body><div role="main"><header /></div></body>', false],
    ['<div role=" Navigation "><header /></div>', false],
    ["<body><div role={'region'}><header /></div></body>", false],
    ['<div role="complementary"><header /></div>', false],
    ['<body><div role="article"><header /></div></body>', false],
    ['<body><div role="note"><header /></div></body>', true],
    ['<body><div role="note region"><header /></div></body>', false],
    ['<body><div role=""><header /></div></body>', true],
    ['<body><div role={kind}><header /></div></body>', null],
    ['<body><div {...props}><header /></div></body>', null],
    ['<body><div {...props} role="main"><header /></div></body>', false],
    ['<body><Panel role="main"><header /></Panel></body>', null],
  ])('reads %s as %s', (source, expected) => {
    expect(read(source)).toBe(expected)
  })
})
