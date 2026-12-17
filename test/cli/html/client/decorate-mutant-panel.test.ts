// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest'

import type { HtmlReport } from '../../../../types/report/html-report'

import { decorateMutantPanel } from '../../../../cli/html/client/decorate-mutant-panel'
import { renderFilesView } from '../../../../cli/html/client/render-files-view'
import { createHtmlReport } from '../../../helpers/create-html-report'
import { indexReport } from '../../../../cli/html/client/index-report'
import { setMarkup } from '../../../../cli/html/client/set-markup'

/**
 * Shows the files page of a report with the panel of a mutant, at a location.
 *
 * @param id - Id of the mutant whose panel shows.
 * @param hash - Location hash of the page.
 * @param report - Data of the report.
 * @returns Ids of the mutants of the report, in its order.
 */
function show(
  id: string,
  hash: string,
  report: HtmlReport = createHtmlReport(),
): string[] {
  let index = indexReport(report)
  let selected = index.byId.get(id)!
  setMarkup(
    document.body,
    `<main id="main">${renderFilesView(index, {
      file: index.files[selected.file]!,
      showSkipped: false,
      treeQuery: '',
      filter: 'all',
      skip: null,
      selected,
    })}</main>`,
  )
  location.hash = hash
  return report.mutants.map(mutant => mutant.id)
}

/**
 * Lists the Re-check buttons of the page.
 *
 * @returns Buttons with `data-live-mutant`.
 */
function findButtons(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>('[data-live-mutant]')]
}

describe('decorateMutantPanel', () => {
  afterEach(() => {
    location.hash = ''
  })

  it.each([
    { hash: '#/mutant/survived0001', disabled: false },
    { hash: '#/mutant/surv', disabled: true },
  ])(
    'puts Re-check first among the actions of the mutant that $hash names, disabled: $disabled',
    ({ disabled, hash }) => {
      let ids = show('survived0001', hash)
      decorateMutantPanel(document, ids, disabled)
      let actions = document.querySelector('#panel .actions')!
      let [button] = findButtons()

      expect(findButtons()).toHaveLength(1)
      expect(actions.firstElementChild).toBe(button)
      expect(button!.dataset['liveMutant']).toBe('survived0001')
      expect(button!.getAttribute('aria-disabled')).toBe(String(disabled))
      expect(button!.className).toBe('text-button')
      expect(button!.textContent.trim()).toBe('Re-check')
      expect(button!.querySelector('svg')!.getAttribute('class')).toBe(
        'icon icon-refresh',
      )
      expect([...actions.children].map(child => child.className)).toStrictEqual(
        ['text-button', 'command', 'text-button'],
      )
    },
  )

  it('offers Re-check for a compile error, which runs like a survivor', () => {
    let ids = show('compile00001', '#/mutant/compile00001')
    decorateMutantPanel(document, ids, false)

    expect(
      findButtons().map(button => button.dataset['liveMutant']),
    ).toStrictEqual(['compile00001'])
  })

  it('takes the mutant whose whole id the location names before one whose id it starts', () => {
    let report = createHtmlReport()
    report.mutants.push({ ...report.mutants[2]!, id: 'surv' })
    let ids = show('surv', '#/mutant/surv', report)
    decorateMutantPanel(document, ids, false)

    expect(
      findButtons().map(button => button.dataset['liveMutant']),
    ).toStrictEqual(['surv'])
  })

  it.each([
    { case: 'an unknown id', hash: '#/mutant/zzzz', id: 'survived0001' },
    { hash: '#/file/src/cart.ts:4', id: 'survived0001', case: 'a file' },
    { case: 'the overview', id: 'survived0001', hash: '#/' },
    {
      hash: '#/mutant/ignored00001',
      case: 'an ignored mutant',
      id: 'ignored00001',
    },
  ])('adds no button at the location of $case', ({ hash, id }) => {
    let ids = show(id, hash)
    decorateMutantPanel(document, ids, false)

    expect(findButtons()).toStrictEqual([])
  })

  it('adds no second button to the panel', () => {
    let ids = show('survived0001', '#/mutant/survived0001')
    decorateMutantPanel(document, ids, true)
    decorateMutantPanel(document, ids, false)

    expect(findButtons()).toHaveLength(1)
    expect(findButtons()[0]!.getAttribute('aria-disabled')).toBe('true')
  })
})
