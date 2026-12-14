import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import test from 'node:test'

delete process.env.SENTRY_DSN
const require = createRequire(import.meta.url)
const github = require('../pages/api/github').default

test('GitHub open-issues counts issues, not pull requests', async t => {
  const previousToken = process.env.GITHUB_TOKENS
  process.env.GITHUB_TOKENS = 'test-token'
  t.after(() => {
    if (previousToken === undefined) delete process.env.GITHUB_TOKENS
    else process.env.GITHUB_TOKENS = previousToken
  })

  let requests = 0
  t.mock.method(globalThis, 'fetch', async (url: URL, options: RequestInit) => {
    requests++
    // The REST repository counter includes PRs; this badge must use GraphQL.
    assert.equal(url.pathname, '/graphql')
    const { query, variables } = JSON.parse(String(options.body))
    assert.match(query, /repository\(owner: \$owner, name: \$repo\)/)
    assert.deepEqual(variables, { owner: 'badgen', repo: 'badgen.net' })
    assert.match(query, /issues\([^)]*states:\s*\[OPEN\][^)]*\)\s*\{\s*totalCount\s*\}/)
    return Response.json({ data: { repository: { issues: { totalCount: 4 } } } })
  })

  const handler = github.meta.handlers['/github/:topic<issues|open-issues|closed-issues>/:owner/:repo']
  const badge = await handler({ topic: 'open-issues', owner: 'badgen', repo: 'badgen.net' })

  assert.deepEqual(badge, { subject: 'open issues', status: '4', color: 'blue' })
  assert.equal(requests, 1)
})

test('GitHub sends labels and refs as variables and hides upstream GraphQL errors', async t => {
  const previousToken = process.env.GITHUB_TOKENS
  process.env.GITHUB_TOKENS = 'test-token'
  t.after(() => {
    if (previousToken === undefined) delete process.env.GITHUB_TOKENS
    else process.env.GITHUB_TOKENS = previousToken
  })

  const label = 'needs "review"'
  const ref = 'refs/heads/feature/example'
  const fetch = t.mock.method(globalThis, 'fetch', async (_url: URL, _options: RequestInit) =>
    Response.json({ errors: [{ type: 'UNEXPECTED', message: 'private upstream detail' }] }))
  const handlers = github.meta.handlers
  const repository = { owner: 'badgen', repo: 'badgen.net' }
  const labelHandler = handlers['/github/:topic<label-issues>/:owner/:repo/:label/:states?<open|closed>']
  const commitHandler = handlers['/github/:topic<commits|last-commit>/:owner/:repo/:ref?']
  const expectedError = { message: 'GitHub GraphQL request failed' }
  await assert.rejects(labelHandler({ ...repository, topic: 'label-issues', label, states: 'closed' }), expectedError)
  await assert.rejects(commitHandler({ ...repository, topic: 'commits', ref }), expectedError)
  await assert.rejects(commitHandler({ ...repository, topic: 'last-commit' }), expectedError)

  const [labelRequest, refRequest, defaultRequest] = fetch.mock.calls.map(({ arguments: [, options] }) =>
    JSON.parse(String(options.body)))
  assert.match(labelRequest.query, /label\(name: \$label\).*states: \[CLOSED\]/)
  assert.ok(!labelRequest.query.includes(label))
  assert.deepEqual(labelRequest.variables, { ...repository, label })
  assert.match(refRequest.query, /ref\(qualifiedName: \$ref\)/)
  assert.deepEqual(refRequest.variables, { ...repository, ref })
  assert.match(defaultRequest.query, /defaultBranchRef/)
  assert.doesNotMatch(defaultRequest.query, /\$ref/)
})
