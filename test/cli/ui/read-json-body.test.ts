import { PassThrough, Readable } from 'node:stream'
import { describe, expect, it } from 'vitest'

import { readJsonBody } from '../../../cli/ui/read-json-body'

describe('readJsonBody', () => {
  it('reads the JSON of a body that comes in chunks', async () => {
    let request = Readable.from([
      Buffer.from('{"paths":'),
      Buffer.from('["src"]}'),
    ])

    await expect(readJsonBody(request as never)).resolves.toStrictEqual({
      value: { paths: ['src'] },
    })
  })

  it('decodes a character whose bytes two chunks share', async () => {
    let bytes = Buffer.from('"€"')
    let request = Readable.from([bytes.subarray(0, 2), bytes.subarray(2)])

    await expect(readJsonBody(request as never)).resolves.toStrictEqual({
      value: '€',
    })
  })

  it('takes a body of 64 KiB', async () => {
    let text = 'x'.repeat(65_534)
    let request = Readable.from([Buffer.from(JSON.stringify(text))])

    await expect(readJsonBody(request as never)).resolves.toStrictEqual({
      value: text,
    })
  })

  it('refuses a body a byte longer once it read the body to its end', async () => {
    let request = Readable.from([Buffer.alloc(65_536, ' '), Buffer.from('1')])

    await expect(readJsonBody(request as never)).resolves.toStrictEqual({
      message: 'The request is too large.',
      status: 413,
    })
    expect(request.readableEnded).toBe(true)
  })

  it.each([
    { chunks: [Buffer.from('paths=src')], name: 'text that is not JSON' },
    { name: 'an empty body', chunks: [] },
  ])('refuses $name', async ({ chunks }) => {
    await expect(
      readJsonBody(Readable.from(chunks) as never),
    ).resolves.toStrictEqual({
      message: 'The request is not JSON.',
      status: 400,
    })
  })

  it('rejects when the client goes away before the body ends', async () => {
    let request = new PassThrough()
    request.write('{"paths":')
    let body = readJsonBody(request as never)
    let error = new Error('aborted')
    request.destroy(error)

    await expect(body).rejects.toBe(error)
  })
})
