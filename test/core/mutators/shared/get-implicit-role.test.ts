import { describe, expect, it } from 'vitest'

import { getImplicitRole } from '../../../../core/mutators/shared/get-implicit-role'
import { createTestFile } from '../../../helpers/create-test-file'

/**
 * Reads the implicit role of an element of a snippet.
 *
 * @param source - JSX of the snippet.
 * @param element - Text of the opening tag to read; the first tag of the
 *   snippet when omitted.
 * @returns The implicit role, or null.
 */
function read(source: string, element?: string): string | null {
  let { sourceCode, find } = createTestFile(`x = ${source}`, 'example.tsx')
  return getImplicitRole(find('JSXOpeningElement', element), sourceCode)
}

describe('getImplicitRole', () => {
  it.each<[string, string]>([
    ['<progress />', 'progressbar'],
    ['<datalist />', 'listbox'],
    ['<textarea />', 'textbox'],
    ['<optgroup />', 'group'],
    ['<fieldset />', 'group'],
    ['<article />', 'article'],
    ['<details />', 'group'],
    ['<button />', 'button'],
    ['<dialog />', 'dialog'],
    ['<figure />', 'figure'],
    ['<option />', 'option'],
    ['<output />', 'status'],
    ['<search />', 'search'],
    ['<tbody />', 'rowgroup'],
    ['<tfoot />', 'rowgroup'],
    ['<thead />', 'rowgroup'],
    ['<meter />', 'meter'],
    ['<table />', 'table'],
    ['<dd />', 'definition'],
    ['<nav />', 'navigation'],
    ['<hr />', 'separator'],
    ['<li />', 'listitem'],
    ['<h1 />', 'heading'],
    ['<h2 />', 'heading'],
    ['<h3 />', 'heading'],
    ['<h4 />', 'heading'],
    ['<h5 />', 'heading'],
    ['<h6 />', 'heading'],
    ['<p />', 'paragraph'],
    ['<main />', 'main'],
    ['<menu />', 'list'],
    ['<dt />', 'term'],
    ['<td />', 'cell'],
    ['<tr />', 'row'],
    ['<ol />', 'list'],
    ['<ul />', 'list'],
  ])('gives %s the role %s', (source, expected) => {
    expect(read(source)).toBe(expected)
  })

  it.each<[string, string | null]>([
    ['<a href="/" />', 'link'],
    ['<a href="" />', 'link'],
    ["<area href={'/'} />", 'link'],
    ['<a {...props} href="/" />', 'link'],
    ['<a />', null],
    ['<area href={url} />', null],
    ['<a href={disabled ? undefined : url} />', null],
    ['<a href />', null],
    ['<a href="/" {...props} />', null],
  ])('reads a link from the href of %s', (source, expected) => {
    expect(read(source)).toBe(expected)
  })

  it.each<[string, string, string | null]>([
    ['<header />', '<header />', 'banner'],
    ['<div><footer /></div>', '<footer />', 'contentinfo'],
    ['<aside />', '<aside />', 'complementary'],
    ['<article><header /></article>', '<header />', null],
    ['<main><footer /></main>', '<footer />', null],
    ['<section><div><aside /></div></section>', '<aside />', null],
    ['<aside><header /></aside>', '<header />', null],
    ['<aside><footer /></aside>', '<footer />', null],
    ['<nav>{links.map(() => <header />)}</nav>', '<header />', null],
  ])('reads the landmark of %s', (source, element, expected) => {
    expect(read(source, element)).toBe(expected)
  })

  it.each<[string, string | null]>([
    ['<form aria-label="Login" />', 'form'],
    ['<form aria-labelledby="title" />', 'form'],
    ['<section aria-label={"News"} />', 'region'],
    ['<form />', null],
    ['<form aria-label=" " />', null],
    ['<section aria-label={label} />', null],
    ['<form aria-label {...props} />', null],
  ])('reads a named landmark from %s', (source, expected) => {
    expect(read(source)).toBe(expected)
  })

  it.each<[string, string | null]>([
    ['<img />', 'img'],
    ['<img alt="Logo" />', 'img'],
    ['<img alt="" />', 'presentation'],
    ["<img alt={''} />", 'presentation'],
    ['<img alt={alt} />', null],
    ['<img alt />', null],
    ['<img {...props} />', null],
  ])('reads the role of the image %s', (source, expected) => {
    expect(read(source)).toBe(expected)
  })

  it.each<[string, string | null]>([
    ['<input />', 'textbox'],
    ['<input type="checkbox" />', 'checkbox'],
    ['<input type="RADIO" />', 'radio'],
    ["<input type={'range'} />", 'slider'],
    ['<input type="number" />', 'spinbutton'],
    ['<input type="search" />', 'searchbox'],
    ['<input type="tel" />', 'textbox'],
    ['<input type="unknown" />', 'textbox'],
    ['<input type="submit" />', 'button'],
    ['<input type="button" />', 'button'],
    ['<input type="reset" />', 'button'],
    ['<input type="image" />', 'button'],
    ['<input type="url" />', 'textbox'],
    ['<input type="email" list="hosts" />', 'combobox'],
    ['<input type="search" list={\'hosts\'} />', 'combobox'],
    ['<input type="checkbox" list="hosts" />', 'checkbox'],
    ['<input type="password" />', null],
    ['<input type="search" list={id} />', null],
    ['<input list />', null],
    ['<input list="hosts" {...props} type="text" />', null],
    ['<input type={kind} />', null],
    ['<input type="text" {...props} />', null],
    ['<input {...props} type="url" />', null],
  ])('reads the role of the input %s', (source, expected) => {
    expect(read(source)).toBe(expected)
  })

  it.each<[string, string | null]>([
    ['<select />', 'combobox'],
    ['<select multiple />', 'listbox'],
    ['<select multiple="multiple" />', 'listbox'],
    ['<select multiple={false} />', 'combobox'],
    ['<select size="4" />', 'listbox'],
    ['<select size={1} />', 'combobox'],
    ['<select size="many" />', null],
    ['<select size={rows} />', null],
    ['<select multiple={many} />', null],
    ['<select {...props} />', null],
  ])('reads the role of the select %s', (source, expected) => {
    expect(read(source)).toBe(expected)
  })

  it.each<[string, string | null]>([
    ['<th />', 'columnheader'],
    ['<th scope="row" />', 'rowheader'],
    ['<th scope="rowgroup" />', 'rowheader'],
    ['<th scope="COLGROUP" />', 'columnheader'],
    ['<th scope="col" />', 'columnheader'],
    ['<th scope="auto" />', null],
    ['<th scope={scope} />', null],
    ['<th {...props} />', null],
  ])('reads the role of the header cell %s', (source, expected) => {
    expect(read(source)).toBe(expected)
  })

  it.each(['<div />', '<span />', '<b />', '<svg:rect />', '<my-element />'])(
    'gives %s no role',
    source => {
      expect(read(source)).toBeNull()
    },
  )
})
