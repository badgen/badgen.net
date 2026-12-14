import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import test from 'node:test'

delete process.env.SENTRY_DSN
const require = createRequire(import.meta.url)
const github = require('../pages/api/github').default.meta.handlers
const codeberg = require('../pages/api/codeberg').default.meta.handlers
const winget = require('../pages/api/winget').default.meta.handlers

test('authenticated REST badge handlers preserve encoded refs and separate query parameters', async t => {
  const previousToken = process.env.GITHUB_TOKENS
  process.env.GITHUB_TOKENS = 'test-token'
  t.after(() => {
    if (previousToken === undefined) delete process.env.GITHUB_TOKENS
    else process.env.GITHUB_TOKENS = previousToken
  })

  const request = t.mock.method(globalThis, 'fetch', async (url: URL) => {
    if (url.pathname.endsWith('/check-runs')) return Response.json({ check_runs: [] })
    if (url.hostname === 'codeberg.org') return Response.json([], { headers: { 'X-Total-Count': '2' } })
    return Response.json([{ name: '1.2.3' }])
  })
  const checks = github['/github/checks/:owner/:repo/:ref/:check_name+']
  const commits = Object.values(codeberg)[0] as (args: Record<string, string>) => Promise<unknown>
  const versions = winget['/winget/:topic/:appId']

  await checks({ owner: 'badgen', repo: 'badgen.net', ref: 'feature/fix', check_name: 'lint+test' })
  await commits({ topic: 'commits', owner: 'forgejo', repo: 'forgejo', ref: 'feature/fix&more+plus' })
  await versions({ topic: 'v', appId: 'Amazon.AWSCLI' })

  const [checkUrl, commitUrl, manifestUrl] = request.mock.calls.map(call => call.arguments[0])
  assert.equal(checkUrl.pathname, '/repos/badgen/badgen.net/commits/feature%2Ffix/check-runs')
  assert.deepEqual([...checkUrl.searchParams], [['check_name', 'lint+test']])
  assert.equal(commitUrl.pathname, '/api/v1/repos/forgejo/forgejo/commits')
  assert.deepEqual([...commitUrl.searchParams], [['limit', '1'], ['sha', 'feature/fix&more+plus']])
  assert.match(manifestUrl.pathname, /\/contents\/manifests\/a\/Amazon\/AWSCLI$/)

  await assert.rejects(checks({ owner: 'badgen', repo: 'invalid/name', ref: 'main' }), { code: 400 })
  await assert.rejects(versions({ topic: 'v', appId: 'Amazon..AWSCLI' }), { code: 400 })
  assert.equal(request.mock.callCount(), 3)
})
