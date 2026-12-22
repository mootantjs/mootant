import { describe, expect, it } from 'vitest'

import { isSolidProgram } from '../../../core/syntax/is-solid-program'
import { createTestFile } from '../../helpers/create-test-file'

/**
 * Tells whether a snippet reads as a Solid program.
 *
 * @param source - Text of the program.
 * @returns Whether the program is a Solid program.
 */
function detect(source: string): boolean {
  let { parsed, tree } = createTestFile(source, 'example.tsx')
  return isSolidProgram(parsed, tree)
}

describe('isSolidProgram', () => {
  it.each([
    "import { createSignal } from 'solid-js'",
    "import { render } from 'solid-js/web'",
    "import type { Component } from 'solid-js'",
    // spell-checker: disable-next-line
    "import { A } from '@solidjs/router'",
    "export * from 'solid-js/store'",
    "export { For } from 'solid-js'",
    "import h from 'solid-js/h'\nimport { render } from 'solid-js/web'",
    "import { a } from 'solid-js/html-entities'",
    '/** @jsxImportSource solid-js */\nlet view = <p>Hi</p>',
    '/* @jsxImportSource solid-js */ let view = <p />',
    '/** @jsxImportSource solid-js/web */\nlet view = <p />',
    'let view = <div classList={{ on: true }} />',
    'let view = <my-list classList={items} />',
    'let view = <input use:model={value} />',
    'let view = <div on:click={go} />',
    // spell-checker: disable-next-line
    'let view = <div oncapture:click={go} />',
    'let view = <video prop:muted={true} />',
    'let view = <div attr:title="Hi" />',
    'let view = <div bool:hidden={hidden} />',
  ])('reads %s as a Solid program', source => {
    expect(detect(source)).toBe(true)
  })

  it.each([
    "import { useState } from 'react'\nlet view = <div className='on' onClick={go} />",
    "import solid from 'solid-jsx'\nlet view = <p />",
    "import { a } from 'my-solid-js'",
    "import { a } from '@solid/router'",
    "export { a } from './solid-js'\nexport { b }",
    "import h from 'solid-js/h'\nlet view = h('p', 'Hi')",
    "import html from 'solid-js/html'\nlet view = html`<p>Hi</p>`",
    "import { h } from 'solid-js/h/jsx-runtime'",
    "export * from 'solid-js/html'",
    '/** @jsxImportSource solid-js-extra */\nlet view = <p />',
    '/** @jsxImportSource solid-js/h */\nlet view = <p />',
    '/** @jsxImportSource preact */\nlet view = <p />',
    '/** @jsxImportSource */\nlet view = <p />',
    'let view = <svg xlink:href="#icon" />',
    'let view = <div class="on">Hello</div>',
    'let view = <List classList={items} />',
    'let view = <List on:click={go} use:tip={tip} />',
    'let view = <ui.List classList={items} />',
  ])('reads %s as no Solid program', source => {
    expect(detect(source)).toBe(false)
  })
})
