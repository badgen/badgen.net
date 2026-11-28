import assert from 'node:assert/strict'
import test from 'node:test'

import type { NextApiRequest, NextApiResponse } from 'next'

import github from '../pages/api/github'

test('GitHub checks badges aggregate check run statuses and conclusions', async t => {
  const previousToken = process.env.GITHUB_TOKENS
  process.env.GITHUB_TOKENS = 'test-token'
  t.after(() => {
    if (previousToken === undefined) delete process.env.GITHUB_TOKENS
    else process.env.GITHUB_TOKENS = previousToken
  })

  const handler = github.meta.handlers['/github/checks/:owner/:repo/:ref?']
  const args = { owner: 'octocat', repo: 'hello-world', ref: 'main' }
  const req = {} as NextApiRequest
  const res = {} as NextApiResponse
  const running = { status: 'in_progress', conclusion: null }
  const completed = (conclusion: string | null) => ({ status: 'completed', conclusion })

  const cases = [
    ['a mix of unfinished, successful, and skipped runs as reported by Sentry',
      [{ status: 'queued', conclusion: null }, completed('success'), completed('skipped'), running, completed('success')], 'pending', 'orange'],
    ['a requested run with an omitted conclusion', [{ status: 'requested' }], 'pending', 'orange'],
    ['a run pending due to concurrency', [{ status: 'pending', conclusion: null }], 'pending', 'orange'],
    ['failure takes precedence over timeout, action required, and pending',
      [running, completed('action_required'), completed('timed_out'), completed('failure')], 'failure', 'red'],
    ['timeout takes precedence over action required and pending',
      [running, completed('action_required'), completed('timed_out')], 'timed_out', 'blue'],
    ['action required takes precedence over pending', [running, completed('action_required')], 'action_required', 'blue'],
    ['success with skipped, cancelled, and neutral runs',
      ['success', 'skipped', 'cancelled', 'neutral'].map(completed), 'success', 'green'],
    ['only skipped, cancelled, and neutral runs', ['skipped', 'cancelled', 'neutral'].map(completed), 'success', 'green'],
    ['an unhandled conclusion alongside success', [completed('stale'), completed('success')], 'unknown', 'grey'],
    ['a completed run with no conclusion', [completed(null)], 'unknown', 'grey'],
    ['an unrecognized status with no conclusion', [{ status: 'future_status', conclusion: null }], 'unknown', 'grey'],
    ['no check runs', [], 'unknown', 'grey'],
  ] as const

  for (const [name, checkRuns, status, color] of cases) {
    await t.test(name, async t => {
      const fetch = t.mock.method(globalThis, 'fetch', async (input) => {
        assert.equal(new URL(String(input)).pathname, '/repos/octocat/hello-world/commits/main/check-runs')
        return Response.json({ check_runs: checkRuns })
      })

      const badge = await handler(args, req, res)
      assert.deepEqual(badge, { subject: 'checks', status, color })
      assert.equal(fetch.mock.callCount(), 1)
    })
  }
})
