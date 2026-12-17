import { describe, expect, it } from 'vitest'

import { formatWorkflowCommand } from '../../../cli/report/format-workflow-command'

describe('formatWorkflowCommand', () => {
  it('writes the properties in their order, then the message', () => {
    expect(
      formatWorkflowCommand(
        'warning',
        [
          ['file', 'src/cart.ts'],
          ['line', 4],
          ['title', 'Mootant'],
        ],
        'size < limit',
      ),
    ).toBe('::warning file=src/cart.ts,line=4,title=Mootant::size < limit')
  })

  it('escapes percent signs and line breaks in the message, and also colons and commas in properties', () => {
    expect(
      formatWorkflowCommand(
        'error',
        [
          ['file', 'src/a,b:c%.ts'],
          ['title', 'Mootant: x\r\ny'],
        ],
        '5% off:\r\n- a, b\n+ c',
      ),
    ).toBe(
      '::error file=src/a%2Cb%3Ac%25.ts,title=Mootant%3A x%0D%0Ay::5%25 off:%0D%0A- a, b%0A+ c',
    )
  })
})
