import type { JSXOpeningElement } from 'oxc-parser'

import { describe, expect, it } from 'vitest'

import type { SemanticKind } from '../../../../core/mutators/shared/get-semantic-kind'

import { getSemanticKind } from '../../../../core/mutators/shared/get-semantic-kind'
import { createTestFile } from '../../../helpers/create-test-file'

/**
 * Looks an attribute of a snippet up in the semantic table.
 *
 * @param source - JSX of the snippet.
 * @param attribute - Text of the attribute.
 * @returns Kind of the attribute, or null.
 */
function read(source: string, attribute: string): SemanticKind | null {
  let { sourceCode, find } = createTestFile(`x = ${source}`, 'example.tsx')
  let node = find('JSXAttribute', attribute)
  return getSemanticKind(
    node,
    sourceCode.getParent(node) as JSXOpeningElement,
    sourceCode,
  )
}

describe('getSemanticKind', () => {
  it.each<[string, string]>([
    ['<p aria-activedescendant={id} />', 'aria-activedescendant={id}'],
    ['<p aria-roledescription="slide" />', 'aria-roledescription="slide"'],
    ['<p aria-errormessage={id} />', 'aria-errormessage={id}'],
    ['<p aria-keyshortcuts="Ctrl+S" />', 'aria-keyshortcuts="Ctrl+S"'],
    ['<p aria-describedby="hint" />', 'aria-describedby="hint"'],
    ['<p aria-description={text} />', 'aria-description={text}'],
    ['<p aria-placeholder="Search" />', 'aria-placeholder="Search"'],
    ['<p aria-labelledby={id} />', 'aria-labelledby={id}'],
    ['<p aria-valuetext="High" />', 'aria-valuetext="High"'],
    ['<p aria-controls={id} />', 'aria-controls={id}'],
    ['<p aria-details={id} />', 'aria-details={id}'],
    ['<p aria-flowto="next" />', 'aria-flowto="next"'],
    ['<p aria-label={title} />', 'aria-label={title}'],
    ['<p aria-owns="menu" />', 'aria-owns="menu"'],
    ['<p id="main" />', 'id="main"'],
    ['<my-element id={id} />', 'id={id}'],
    ['<img alt="Logo" />', 'alt="Logo"'],
    ['<area alt={alt} />', 'alt={alt}'],
    ['<input alt="Go" />', 'alt="Go"'],
    ['<input placeholder="Email" />', 'placeholder="Email"'],
    ['<textarea placeholder={hint} />', 'placeholder={hint}'],
    ['<button name="action" />', 'name="action"'],
    ['<fieldset name={group} />', 'name={group}'],
    ['<form name="login" />', 'name="login"'],
    ['<input name={field} />', 'name={field}'],
    ['<output name="total" />', 'name="total"'],
    ['<select name="size" />', 'name="size"'],
    ['<textarea name="note" />', 'name="note"'],
    ['<input defaultValue={user.name} />', 'defaultValue={user.name}'],
    ['<select defaultValue="m" />', 'defaultValue="m"'],
    ['<textarea defaultValue={text} />', 'defaultValue={text}'],
    ['<label htmlFor="email" />', 'htmlFor="email"'],
    ['<label for={id} />', 'for={id}'],
    ['<output htmlFor="a b" />', 'htmlFor="a b"'],
  ])('reads %s as text', (source, attribute) => {
    expect(read(source, attribute)).toBe('text')
  })

  it.each<[string, string, SemanticKind]>([
    ['<a href="/home" />', 'href="/home"', 'destination'],
    ['<area href={url} />', 'href={url}', 'destination'],
    ['<form action={save} />', 'action={save}', 'destination'],
    ['<Link to="/help" />', 'to="/help"', 'destination'],
    ['<Link href={url} />', 'href={url}', 'destination'],
    ['<UI.Link to={route} />', 'to={route}', 'destination'],
    ['<p aria-disabled={off} />', 'aria-disabled={off}', 'state'],
    ['<p aria-expanded={open} />', 'aria-expanded={open}', 'state'],
    ['<p aria-selected="true" />', 'aria-selected="true"', 'state'],
    ['<p aria-checked={on} />', 'aria-checked={on}', 'state'],
    ['<p aria-current="page" />', 'aria-current="page"', 'state'],
    ['<p aria-invalid={bad} />', 'aria-invalid={bad}', 'state'],
    ['<p aria-pressed={on} />', 'aria-pressed={on}', 'state'],
    ['<div aria-hidden={hide} />', 'aria-hidden={hide}', 'state'],
    ['<p aria-busy={saving} />', 'aria-busy={saving}', 'state'],
    ['<input defaultChecked={on} />', 'defaultChecked={on}', 'state'],
    ['<button disabled={busy} />', 'disabled={busy}', 'flag'],
    ['<input required />', 'required', 'flag'],
    ['<input readOnly />', 'readOnly', 'flag'],
    ['<input readonly />', 'readonly', 'flag'],
    ['<select multiple />', 'multiple', 'flag'],
    ['<div hidden={!show} />', 'hidden={!show}', 'flag'],
    ['<details open />', 'open', 'flag'],
    ['<input type="email" />', 'type="email"', 'type'],
    ['<button type={kind} />', 'type={kind}', 'type'],
    ['<span role="alert" />', 'role="alert"', 'role'],
    ['<nav role="navigation" />', 'role="navigation"', 'role'],
    ['<div role="" />', 'role=""', 'role'],
    ['<div role={role} />', 'role={role}', 'role'],
  ])('reads %s as %s', (source, attribute, expected) => {
    expect(read(source, attribute)).toBe(expected)
  })

  it.each<[string, string]>([
    ['<p title="Save" />', 'title="Save"'],
    ['<p className="row" />', 'className="row"'],
    ['<p aria-live="polite" />', 'aria-live="polite"'],
    ['<p aria-modal="true" />', 'aria-modal="true"'],
    ['<svg aria-hidden="true" />', 'aria-hidden="true"'],
    ['<img aria-hidden={hide} />', 'aria-hidden={hide}'],
    ['<i aria-hidden />', 'aria-hidden'],
    ['<div alt="x" />', 'alt="x"'],
    ['<div placeholder="x" />', 'placeholder="x"'],
    ['<div name="x" />', 'name="x"'],
    ['<p htmlFor="x" />', 'htmlFor="x"'],
    ['<div href="/x" />', 'href="/x"'],
    ['<div action="/x" />', 'action="/x"'],
    ['<a to="/x" />', 'to="/x"'],
    ['<ol type="1" />', 'type="1"'],
    ['<a type="text/html" />', 'type="text/html"'],
    ['<Field name="email" />', 'name="email"'],
    ['<Box role="alert" />', 'role="alert"'],
    ['<Button disabled={busy} />', 'disabled={busy}'],
    ['<a xlink:href="#icon" />', 'xlink:href="#icon"'],
    ['<svg:rect id="box" />', 'id="box"'],
  ])('leaves %s out of the table', (source, attribute) => {
    expect(read(source, attribute)).toBeNull()
  })

  it.each<[string, string, SemanticKind | null]>([
    ['<svg><linearGradient id="fill" /></svg>', 'id="fill"', null],
    ['<svg><use href="#icon" /></svg>', 'href="#icon"', null],
    ['<svg><a href={url} /></svg>', 'href={url}', null],
    ['<svg><path aria-label="x" /></svg>', 'aria-label="x"', null],
    ['<svg aria-label="Logo" />', 'aria-label="Logo"', 'text'],
    ['<svg role="img" />', 'role="img"', 'role'],
    [
      '<svg><foreignObject><input name="a" /></foreignObject></svg>',
      'name="a"',
      'text',
    ],
  ])('reads the SVG attribute of %s', (source, attribute, expected) => {
    expect(read(source, attribute)).toBe(expected)
  })
})
