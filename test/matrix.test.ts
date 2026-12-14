import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import test from 'node:test'

delete process.env.SENTRY_DSN
const require = createRequire(import.meta.url)
const { meta } = require('../pages/api/matrix').default
const handler = meta.handlers['/matrix/members/:room/:server?']
const args = { room: 'test', server: 'matrix.example.invalid' }
const roomId = '!room:homeserver.example.invalid'
const discovery = { 'm.homeserver': { base_url: 'https://homeserver.example.invalid/subpath/' } }

test('Matrix can find a public room on a later page of a delegated homeserver', async t => {
  const network = t.mock.method(globalThis, 'fetch', async (url: URL) => {
    if (url.pathname === '/.well-known/matrix/client') return Response.json(discovery)
    assert.equal(url.hostname, 'homeserver.example.invalid')
    assert.ok(url.pathname.startsWith('/subpath/_matrix/client/r0/'))
    if (url.pathname.includes('/directory/room/')) return Response.json({ room_id: roomId })
    if (url.searchParams.get('since') === 'next') {
      return Response.json({ chunk: [{ room_id: roomId, num_joined_members: 3 }] })
    }
    return Response.json({ chunk: [], next_batch: 'next' })
  })

  const badge = await handler(args)
  assert.equal(badge.status.trim().replace(/\s+/g, ' '), '3 members')
  assert.equal(network.mock.callCount(), 4)
})

test('Matrix stops for repeated cursors and after five pages', async t => {
  for (const [unique, expectedPages] of [[false, 2], [true, 5]] as const) {
    await t.test(unique ? 'page budget' : 'repeated cursor', async t => {
      let pages = 0
      const cursors: Array<string | null> = []
      t.mock.method(globalThis, 'fetch', async (url: URL) => {
        if (url.pathname === '/.well-known/matrix/client') return Response.json(discovery)
        if (url.pathname.includes('/directory/room/')) return Response.json({ room_id: roomId })
        cursors.push(url.searchParams.get('since'))
        pages++
        return Response.json({ chunk: [], next_batch: unique ? `page-${pages}` : 'next' })
      })
      assert.equal((await handler(args)).status, 'unknown')
      assert.equal(pages, expectedPages)
      assert.equal(cursors[0], null)
      assert.equal(new Set(cursors).size, expectedPages)
    })
  }
})

test('Matrix uses one deadline across discovery, alias lookup, and pagination', async t => {
  const deadline = new AbortController()
  const timeout = t.mock.method(AbortSignal, 'timeout', () => new AbortController().signal)
  timeout.mock.mockImplementationOnce(() => deadline.signal)
  const network = t.mock.method(globalThis, 'fetch', async (url: URL, init: RequestInit) => {
    assert.equal(init.signal?.aborted, false)
    if (url.pathname === '/.well-known/matrix/client') return Response.json(discovery)
    if (url.pathname.includes('/directory/room/')) return Response.json({ room_id: roomId })
    deadline.abort(new DOMException('Matrix deadline expired', 'TimeoutError'))
    assert.equal(init.signal?.aborted, true)
    return Response.json({ chunk: [], next_batch: 'next' })
  })
  await assert.rejects(handler(args), { name: 'TimeoutError' })
  assert.equal(network.mock.callCount(), 3)
  assert.equal(timeout.mock.calls[0].arguments[0], 6400)
})

test('Matrix rejects invalid discovery URLs before contacting the homeserver', async t => {
  const network = t.mock.method(globalThis, 'fetch', async () => Response.json({
    'm.homeserver': { base_url: 'http://homeserver.example.invalid/' },
  }))
  await assert.rejects(handler(args), { status: 'invalid homeserver', code: 502 })
  assert.equal(network.mock.callCount(), 1)
})
