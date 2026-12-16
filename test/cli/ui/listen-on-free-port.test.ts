import type { AddressInfo } from 'node:net'

import { onTestFinished, describe, expect, it, vi } from 'vitest'
import { EventEmitter } from 'node:events'
import { createServer } from 'node:http'

import { listenOnFreePort } from '../../../cli/ui/listen-on-free-port'

describe('listenOnFreePort', () => {
  it('starts the server on a free port of the loopback address', async () => {
    let server = createServer()
    onTestFinished(async () => {
      await new Promise(resolve => {
        server.close(resolve)
      })
    })
    let port = await listenOnFreePort(server)

    expect(port).toBeGreaterThan(0)
    expect(server.address()).toStrictEqual({
      address: '127.0.0.1',
      family: 'IPv4',
      port,
    })
    expect(server.listenerCount('error')).toBe(0)
  })

  it('stops listening for errors once the server listens', async () => {
    let listeners: number[] = []
    // eslint-disable-next-line unicorn/prefer-event-target -- A Server is an EventEmitter.
    let server = Object.assign(new EventEmitter(), {
      listen: vi.fn<
        (port: number, host: string, onListening: () => void) => void
      >((_port, _host, onListening) => {
        listeners.push(server.listenerCount('error'))
        onListening()
      }),
      address: vi.fn<() => AddressInfo>(() => ({
        address: '127.0.0.1',
        family: 'IPv4',
        port: 4321,
      })),
    })

    await expect(listenOnFreePort(server as never)).resolves.toBe(4321)

    expect(server.listen).toHaveBeenCalledExactlyOnceWith(
      0,
      '127.0.0.1',
      expect.any(Function),
    )
    expect(listeners).toStrictEqual([1])
    expect(server.listenerCount('error')).toBe(0)
  })

  it('rejects with the error of a server that cannot listen', async () => {
    let error = new Error('listen EADDRNOTAVAIL: address not available')
    // eslint-disable-next-line unicorn/prefer-event-target -- A Server is an EventEmitter.
    let server = Object.assign(new EventEmitter(), {
      listen: vi.fn<
        (port: number, host: string, onListening: () => void) => void
      >(() => {
        server.emit('error', error)
      }),
      address: vi.fn<() => AddressInfo>(),
    })

    await expect(listenOnFreePort(server as never)).rejects.toBe(error)

    expect(server.address).not.toHaveBeenCalled()
  })
})
