import { describe, expect, it } from 'vitest'

import { listMutants } from '../../../core/testing/list-mutants'

/**
 * Lists the whole file after each change of jsx-element alone.
 *
 * @param code - Component source.
 * @returns The text of each mutant.
 */
async function changes(code: string): Promise<string[]> {
  let result = await listMutants({
    mutators: { 'jsx-element': 'on' },
    filename: 'component.tsx',
    code,
  })
  return result.mutants.map(mutant => mutant.code)
}

describe('jsxElement', () => {
  it.each([
    ['<p aria-label={title}/>', '<p aria-label={undefined}/>'],
    ['<p aria-describedby={hint.id}/>', '<p aria-describedby={undefined}/>'],
    ['<input id={id}/>', '<input id={undefined}/>'],
    ['<label for={field.id}/>', '<label for={undefined}/>'],
    ['<label htmlFor={id}/>', '<label htmlFor={undefined}/>'],
    ['<img alt={product?.name}/>', '<img alt={undefined}/>'],
    ['<input placeholder={hint}/>', '<input placeholder={undefined}/>'],
    ['<select name={field}/>', '<select name={undefined}/>'],
    ['<input defaultValue={user.name}/>', '<input defaultValue={undefined}/>'],
    [
      'function A(undefined){return <p aria-label={label}/>}',
      'function A(undefined){return <p aria-label={void 0}/>}',
    ],
  ])('clears the text attribute of %s', async (code, expected) => {
    await expect(changes(code)).resolves.toStrictEqual([expected])
  })

  it.each([
    ['<p aria-busy={flags?.saving}/>', '<p aria-busy={undefined}/>'],
    ['<button aria-expanded={open}/>', '<button aria-expanded={undefined}/>'],
    ['<input defaultChecked={value}/>', '<input defaultChecked={undefined}/>'],
    ['<button type={kind}/>', '<button type={undefined}/>'],
    ['<div role={role}/>', '<div role={undefined}/>'],
  ])('clears the state, type or role of %s', async (code, expected) => {
    await expect(changes(code)).resolves.toStrictEqual([expected])
  })

  it.each([
    ['<button disabled={busy}/>', '<button disabled={false}/>'],
    ['<div hidden={state.hidden}/>', '<div hidden={false}/>'],
    ['<input readOnly/>', '<input readOnly={false}/>'],
    ['<input readonly/>', '<input readonly={false}/>'],
    ['<details open/>', '<details open={false}/>'],
  ])('turns off the flag of %s', async (code, expected) => {
    await expect(changes(code)).resolves.toStrictEqual([expected])
  })

  it.each([
    ['<a href={url()}/>', "<a href={''}/>"],
    ['<a href={links?.home()}/>', "<a href={''}/>"],
    ['<form action={save}/>', "<form action={''}/>"],
    ['<Link to={target}/>', "<Link to={''}/>"],
    ['<Link href={url}/>', "<Link href={''}/>"],
    ['<UI.Link to={routes.home}/>', "<UI.Link to={''}/>"],
  ])('empties the destination of %s', async (code, expected) => {
    await expect(changes(code)).resolves.toStrictEqual([expected])
  })

  it.each([
    ['<span role="alert"/>', '<span />'],
    ['<nav role="list"/>', '<nav />'],
    [
      '<article><header role="banner"/></article>',
      '<article><header /></article>',
    ],
    [
      '<a href={disabled ? undefined : url} role="link"/>',
      '<a href={disabled ? undefined : url} />',
    ],
    ['<input list={listId} role="combobox"/>', '<input list={listId} />'],
  ])('removes the quoted role of %s', async (code, expected) => {
    await expect(changes(code)).resolves.toStrictEqual([expected])
  })

  it.each([
    ['<form><input {...rest} /></form>', '<form><input  /></form>'],
    ['<div {...props.input}/>', '<div />'],
  ])('removes the spread of %s', async (code, expected) => {
    await expect(changes(code)).resolves.toStrictEqual([expected])
  })

  it.each([
    ['<>{children}</>', '<>{null}</>'],
    ['<p>{(name as string)}</p>', '<p>{(null)}</p>'],
    ['<b>{user?.name}</b>', '<b>{null}</b>'],
    ['<p>{children}Save</p>', '<p>{null}Save</p>'],
  ])('clears the rendered read of %s', async (code, expected) => {
    await expect(changes(code)).resolves.toStrictEqual([expected])
  })

  it.each([
    ['<b>Save</b>', '<b></b>'],
    ['<b>５</b>', '<b></b>'],
    ['<a href="/">Home</a>', '<a href="/"></a>'],
    ['<b>Tom &amp; Jerry</b>', '<b></b>'],
    ['<p>\n  Save\n</p>', '<p>\n  \n</p>'],
    ['<b> Save </b>', '<b>  </b>'],
    ['<b>{/* note */}Save</b>', '<b>{/* note */}</b>'],
    ['<p>Hello <b>world</b></p>', '<p>Hello <b></b></p>'],
    ['<Box icon={<b>Save</b>} />', '<Box icon={<b></b>} />'],
  ])('removes the caption of %s', async (code, expected) => {
    await expect(changes(code)).resolves.toStrictEqual([expected])
  })

  it.each([
    '<input value={v} onChange={change} ref={ref} checked={checked} key={key}/>',
    '<span title={undefined} className={styles.row} style={style}/>',
    '<p hidden={!show} disabled={busy || blocked} required={true}/>',
    '<input autoFocus/>',
    '<input aria-hidden/>',
    '<p aria-live={mode} aria-modal={modal}/>',
    '<a role="link" href="/"/>',
    '<a role="link" href={\'/\'}/>',
    '<ul role="list"/>',
    '<nav role="navigation"/>',
    '<img alt="" role="none"/>',
    '<header role="banner"/>',
    '<span role=""/>',
    '<input type="email" name="email" disabled="disabled"/>',
    '<svg aria-hidden={hide}/>',
    '<svg><path id={id} {...rest}/></svg>',
    '<svg:path id={id}/>',
    '<x ns:attr={id} />',
    '<p aria-label=<b /> />',
    "<a href={'/items/' + id} />",
    '<input {...getStyles()} />',
    '<X.Y/>',
  ])('keeps the attributes of %s', async code => {
    await expect(changes(code)).resolves.toStrictEqual([])
  })

  it.each([
    '<Box disabled={busy} amount={sum} id={id} aria-label={label}/>',
    '<Box role="alert"/>',
    "<Link to={'/help'} />",
    '<Box {...rest}/>',
    '<Card key={item.id} {...item} />',
    '<Tooltip>{trigger}</Tooltip>',
    '<Title>Hello</Title>',
    '<Box icon=<b>Save</b> />',
  ])('leaves %s to the component', async code => {
    await expect(changes(code)).resolves.toStrictEqual([])
  })

  it.each([
    '<a>{read()}{undefined}{/* skip */} ! </a>',
    'function X(flag:boolean){ return <p>{flag}</p> }',
    '<b>&nbsp;</b>',
    '<b>&times;</b>',
    '<b>&#160;&mdash;</b>',
    '<b><i /> Save</b>',
    '<p>Save<br/></p>',
    '<>Hello</>',
    'delete (<button disabled role="link" {...rest}>Save</button>)',
  ])('changes no content of %s', async code => {
    await expect(changes(code)).resolves.toStrictEqual([])
  })

  it.each([
    'input',
    'textarea',
    'select',
    'button',
    'meter',
    'output',
    'progress',
  ])('keeps the label link of a label around a %s', async tag => {
    await expect(
      changes(
        `<label htmlFor={id}><span>{icon}<${tag} id={id} /></span></label>`,
      ),
    ).resolves.toStrictEqual([
      `<label htmlFor={id}><span>{null}<${tag} id={id} /></span></label>`,
      `<label htmlFor={id}><span>{icon}<${tag} id={undefined} /></span></label>`,
    ])
  })

  it('keeps the for link of a label around an input', async () => {
    await expect(
      changes('<label for={id}><input /></label>'),
    ).resolves.toStrictEqual([])
  })

  it('changes the other attributes of a label around an input', async () => {
    await expect(
      changes(
        '<label htmlFor={id} id={labelId} aria-describedby={hint}><input /></label>',
      ),
    ).resolves.toStrictEqual([
      '<label htmlFor={id} id={undefined} aria-describedby={hint}><input /></label>',
      '<label htmlFor={id} id={labelId} aria-describedby={undefined}><input /></label>',
    ])
  })

  it.each([
    ['<input type="hidden" />', '<input type="hidden" />'],
    ["<input type={'HIDDEN'} />", "<input type={'HIDDEN'} />"],
    ['<Checkbox />', '<Checkbox />'],
  ])('clears the label link of a label around %s', async (control, kept) => {
    await expect(
      changes(`<label htmlFor={id}>${control}</label>`),
    ).resolves.toStrictEqual([`<label htmlFor={undefined}>${kept}</label>`])
  })

  it.each(['component.jsx', 'component.tsx'])(
    'honors the attribute focus of %s',
    async filename => {
      let { ignored, mutants } = await listMutants({
        code: '<input\n// mootant-ignore-next-line jsx-element: external\n{...props} />',
        extends: ['recommended'],
        filename,
      })
      expect(ignored).toMatchObject([
        { focus: { original: '{...props}', line: 3 }, mutator: 'jsx-element' },
      ])
      expect(mutants).toStrictEqual([])
    },
  )

  it.each(['recommended', 'strict'])(
    'makes the same changes to a form in %s',
    async preset => {
      let { mutants } = await listMutants({
        code: [
          'export function Login({ error, busy, user, props }) {',
          '  return (',
          '    <form action={user.url}>',
          '      <label htmlFor={user.id}>Email</label>',
          '      <input id={user.id} required disabled={busy} {...props} />',
          '      <p role="alert">{error}</p>',
          '    </form>',
          '  )',
          '}',
        ].join('\n'),
        filename: 'login.jsx',
        extends: [preset],
      })

      expect(
        mutants
          .filter(mutant => mutant.mutator === 'jsx-element')
          .map(({ replacement, original, focus }) => [
            focus?.original ?? original,
            focus?.replacement ?? replacement,
          ]),
      ).toStrictEqual([
        ['user.url', "''"],
        ['Email', ''],
        ['user.id', 'undefined'],
        ['required', 'required={false}'],
        ['{...props}', ''],
        ['user.id', 'undefined'],
        ['busy', 'false'],
        ['role="alert"', ''],
        ['error', 'null'],
      ])
    },
  )

  it('writes each caption of a list with more than 8 items on its own item', async () => {
    let items = Array.from(
      { length: 9 },
      (_, index) => `<li>Item ${index}</li>`,
    )
    let { mutants, skipped } = await listMutants({
      code: `x = <ul>${items.join('')}</ul>`,
      mutators: { 'jsx-element': 'on' },
      filename: 'list.jsx',
      skipped: true,
    })

    expect(
      mutants.map(({ replacement, original }) => [original, replacement]),
    ).toStrictEqual(items.map(item => [item, '<li></li>']))
    expect(skipped).toStrictEqual([])
  })

  it.each<[string, string, { original: string; column: number; line: number }]>(
    [
      [
        'x = (\n  <p>\n    Save changes\n  </p>\n)',
        '<p>\n    \n  </p>',
        { original: 'Save changes', column: 5, line: 3 },
      ],
      [
        [
          'export function Home() {',
          '  return (',
          '    <main>',
          '      Welcome back,',
          '      friend',
          '    </main>',
          '  )',
          '}',
        ].join('\n'),
        '<main>\n      \n    </main>',
        { original: 'Welcome back,\n      friend', column: 7, line: 4 },
      ],
    ],
  )(
    'places the focus of the caption of %j on its first visible character',
    async (code, replacement, focus) => {
      let { mutants } = await listMutants({
        mutators: { 'jsx-element': 'on' },
        filename: 'component.tsx',
        code,
      })

      expect(mutants).toMatchObject([
        { focus: { ...focus, replacement: '' }, replacement },
      ])
    },
  )

  it('honors an ignore comment above a caption', async () => {
    let { ignored, mutants } = await listMutants({
      code: 'x = (\n  <p>\n    {/* mootant-ignore-next-line jsx-element: copy */}\n    Save\n  </p>\n)',
      mutators: { 'jsx-element': 'on' },
      filename: 'component.tsx',
    })

    expect(ignored).toMatchObject([
      { focus: { original: 'Save', line: 4 }, mutator: 'jsx-element' },
    ])
    expect(mutants).toStrictEqual([])
  })
})
